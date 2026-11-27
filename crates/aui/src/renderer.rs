//! Real headless `wgpu 30` + `egui-wgpu 0.37` offscreen frame renderer for AUI.
//!
//! Executes an actual GPU `wgpu::RenderPass` (clear + `egui_wgpu::Renderer::render`)
//! into an RGBA8 offscreen texture and reads the pixels back into `RgbaFrame`.

use aphrody_craft_gpui::gpu::RgbaFrame;
use thiserror::Error;

use crate::adapters::egui_adapter;
use crate::compositor::AuiSurfaceTarget;

/// Structured fail-fast GPU rendering error.
#[derive(Debug, Error)]
pub enum AuiRenderError {
    #[error("no wgpu 30 adapter available on this host")]
    NoAdapter,
    #[error("wgpu device request failed: {0}")]
    Device(String),
    #[error("wgpu staging buffer map failed: {0}")]
    Readback(String),
}

/// Render one live `egui 0.37` UI callback on a real `wgpu 30` device into an `RgbaFrame`.
pub fn render_egui_offscreen(
    target: AuiSurfaceTarget,
    clear_rgba: [f64; 4],
    mut ui_fn: impl FnMut(&mut egui::Ui),
) -> Result<RgbaFrame, AuiRenderError> {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::HighPerformance,
        compatible_surface: None,
        force_fallback_adapter: false,
        ..Default::default()
    }))
    .map_err(|_| AuiRenderError::NoAdapter)?;

    let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
        label: Some("aphrody-aui-offscreen"),
        ..Default::default()
    }))
    .map_err(|e| AuiRenderError::Device(e.to_string()))?;

    let format = wgpu::TextureFormat::Rgba8Unorm;
    let texture = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("aphrody-aui-color"),
        size: wgpu::Extent3d {
            width: target.width_px,
            height: target.height_px,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    });
    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());

    let ctx = egui::Context::default();
    let scale = (target.scale_milli as f32) / 1000.0;
    let raw_input = egui::RawInput {
        screen_rect: Some(egui::Rect::from_min_size(
            egui::Pos2::ZERO,
            egui::vec2(
                (target.width_px as f32) / scale,
                (target.height_px as f32) / scale,
            ),
        )),
        ..Default::default()
    };
    let mut full_output = ctx.run_ui(raw_input, |ui| ui_fn(ui));
    let clipped = ctx.tessellate(full_output.shapes, scale);

    let mut renderer =
        egui_wgpu::Renderer::new(&device, format, egui_wgpu::RendererOptions::default());
    let screen = egui_adapter::to_screen_descriptor(target);

    let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
        label: Some("aphrody-aui-encoder"),
    });
    for (id, deltas) in &full_output.textures_delta.set {
        for delta in deltas {
            renderer.update_texture(&device, &queue, *id, delta);
        }
    }
    full_output.textures_delta.clear();
    renderer.update_buffers(&device, &queue, &mut encoder, &clipped, &screen);

    {
        let rpass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("aphrody-aui-pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: &view,
                resolve_target: None,
                depth_slice: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color {
                        r: clear_rgba[0],
                        g: clear_rgba[1],
                        b: clear_rgba[2],
                        a: clear_rgba[3],
                    }),
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
            multiview_mask: None,
        });
        renderer.render(&mut rpass.forget_lifetime(), &clipped, &screen);
    }

    let unpadded_bytes_per_row = target.width_px * 4;
    let align = wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
    let padded_bytes_per_row = unpadded_bytes_per_row.div_ceil(align) * align;
    let staging = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("aphrody-aui-readback"),
        size: u64::from(padded_bytes_per_row) * u64::from(target.height_px),
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });

    encoder.copy_texture_to_buffer(
        wgpu::TexelCopyTextureInfo {
            texture: &texture,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        wgpu::TexelCopyBufferInfo {
            buffer: &staging,
            layout: wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(padded_bytes_per_row),
                rows_per_image: Some(target.height_px),
            },
        },
        wgpu::Extent3d {
            width: target.width_px,
            height: target.height_px,
            depth_or_array_layers: 1,
        },
    );

    queue.submit(Some(encoder.finish()));

    let slice = staging.slice(..);
    let (tx, rx) = std::sync::mpsc::channel();
    slice.map_async(wgpu::MapMode::Read, move |res| {
        let _ = tx.send(res);
    });
    let _ = device.poll(wgpu::PollType::wait_indefinitely());
    rx.recv()
        .map_err(|e| AuiRenderError::Readback(e.to_string()))?
        .map_err(|e| AuiRenderError::Readback(format!("{e:?}")))?;

    let mapped = slice
        .get_mapped_range()
        .map_err(|e| AuiRenderError::Readback(e.to_string()))?;
    let mut pixels = Vec::with_capacity((unpadded_bytes_per_row * target.height_px) as usize);
    for row in 0..target.height_px {
        let start = (row * padded_bytes_per_row) as usize;
        let end = start + (unpadded_bytes_per_row as usize);
        pixels.extend_from_slice(&mapped[start..end]);
    }
    drop(mapped);
    staging.unmap();

    RgbaFrame::from_rgba(target.width_px, target.height_px, pixels)
        .ok_or_else(|| AuiRenderError::Readback("invalid RGBA buffer length".to_owned()))
}

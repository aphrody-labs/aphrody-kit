//! Zero-copy sRGB, perceptual OKLab/OKLCH color math, and WCAG 2.2 contrast utilities.

use serde::{Deserialize, Serialize};
use zerocopy::{FromBytes, Immutable, IntoBytes, KnownLayout, Unaligned};

/// Packed 32-bit sRGB color (`0xRRGGBBAA`, `#[repr(C)]`, zero-copy POD).
#[derive(
    Debug,
    Clone,
    Copy,
    PartialEq,
    Eq,
    Hash,
    Serialize,
    Deserialize,
    FromBytes,
    IntoBytes,
    Immutable,
    KnownLayout,
    Unaligned,
)]
#[repr(C)]
pub struct CraftColor {
    pub r: u8,
    pub g: u8,
    pub b: u8,
    pub a: u8,
}

/// Perceptual OKLab coordinates (`L in [0, 1]`, `a`, `b`, `alpha in [0, 1]`).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Oklab {
    pub l: f64,
    pub a: f64,
    pub b: f64,
    pub alpha: f64,
}

/// Cylindrical perceptual OKLCH coordinates (`L in [0, 1]`, `C >= 0`, `h` in degrees `[0, 360)`).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Oklch {
    pub l: f64,
    pub c: f64,
    pub h: f64,
    pub alpha: f64,
}

#[inline]
fn srgb_to_linear(channel: u8) -> f64 {
    let s = f64::from(channel) / 255.0;
    if s <= 0.04045 {
        s / 12.92
    } else {
        ((s + 0.055) / 1.055).powf(2.4)
    }
}

#[inline]
fn linear_to_srgb(linear: f64) -> u8 {
    let clamped = linear.clamp(0.0, 1.0);
    let s = if clamped <= 0.003_130_8 {
        12.92 * clamped
    } else {
        1.055 * clamped.powf(1.0 / 2.4) - 0.055
    };
    (s.clamp(0.0, 1.0) * 255.0).round() as u8
}

impl CraftColor {
    #[must_use]
    pub const fn rgba(r: u8, g: u8, b: u8, a: u8) -> Self {
        Self { r, g, b, a }
    }

    #[must_use]
    pub const fn rgb(r: u8, g: u8, b: u8) -> Self {
        Self { r, g, b, a: 255 }
    }

    #[must_use]
    pub const fn from_hex24(rgb: u32) -> Self {
        Self::rgb(
            ((rgb >> 16) & 0xff) as u8,
            ((rgb >> 8) & 0xff) as u8,
            (rgb & 0xff) as u8,
        )
    }

    #[must_use]
    pub const fn to_hex24(self) -> u32 {
        ((self.r as u32) << 16) | ((self.g as u32) << 8) | (self.b as u32)
    }

    /// Relative luminance per WCAG 2.2.
    #[must_use]
    pub fn relative_luminance(self) -> f64 {
        0.2126 * srgb_to_linear(self.r)
            + 0.7152 * srgb_to_linear(self.g)
            + 0.0722 * srgb_to_linear(self.b)
    }

    /// WCAG 2.2 contrast ratio between `self` and `other` in `[1.0, 21.0]`.
    #[must_use]
    pub fn contrast_ratio(self, other: Self) -> f64 {
        let l1 = self.relative_luminance();
        let l2 = other.relative_luminance();
        let (hi, lo) = if l1 >= l2 { (l1, l2) } else { (l2, l1) };
        (hi + 0.05) / (lo + 0.05)
    }

    /// Convert sRGB to Björn Ottosson's perceptual OKLab space.
    #[must_use]
    pub fn to_oklab(self) -> Oklab {
        let r = srgb_to_linear(self.r);
        let g = srgb_to_linear(self.g);
        let b = srgb_to_linear(self.b);

        let l_ = (0.412_221_470_8 * r + 0.536_332_536_3 * g + 0.051_445_992_9 * b).cbrt();
        let m_ = (0.211_903_498_2 * r + 0.680_699_545_1 * g + 0.107_396_956_6 * b).cbrt();
        let s_ = (0.088_302_461_9 * r + 0.281_718_837_6 * g + 0.629_978_700_5 * b).cbrt();

        Oklab {
            l: 0.210_454_255_3 * l_ + 0.793_617_785_0 * m_ - 0.004_072_046_8 * s_,
            a: 1.977_998_495_1 * l_ - 2.428_592_205_0 * m_ + 0.450_593_709_9 * s_,
            b: 0.025_904_037_1 * l_ + 0.782_771_766_2 * m_ - 0.808_675_766_0 * s_,
            alpha: f64::from(self.a) / 255.0,
        }
    }

    /// Convert perceptual OKLab back into clamped 8-bit sRGB.
    #[must_use]
    pub fn from_oklab(lab: Oklab) -> Self {
        let l_ = lab.l + 0.396_337_777_4 * lab.a + 0.215_803_757_3 * lab.b;
        let m_ = lab.l - 0.105_561_345_8 * lab.a - 0.063_854_172_8 * lab.b;
        let s_ = lab.l - 0.089_484_177_5 * lab.a - 1.291_485_548_0 * lab.b;

        let l = l_ * l_ * l_;
        let m = m_ * m_ * m_;
        let s = s_ * s_ * s_;

        let r = 4.076_741_662_1 * l - 3.307_711_591_3 * m + 0.230_969_929_2 * s;
        let g = -1.268_438_004_6 * l + 2.609_757_401_1 * m - 0.341_319_396_5 * s;
        let b = -0.004_196_086_3 * l - 0.703_418_614_7 * m + 1.707_614_701_0 * s;

        Self {
            r: linear_to_srgb(r),
            g: linear_to_srgb(g),
            b: linear_to_srgb(b),
            a: (lab.alpha.clamp(0.0, 1.0) * 255.0).round() as u8,
        }
    }

    /// Convert sRGB to cylindrical OKLCH (`h` in degrees `[0, 360)`).
    #[must_use]
    pub fn to_oklch(self) -> Oklch {
        let lab = self.to_oklab();
        let c = lab.a.hypot(lab.b);
        let h = if c < 1e-7 {
            0.0
        } else {
            lab.b.atan2(lab.a).to_degrees().rem_euclid(360.0)
        };
        Oklch {
            l: lab.l,
            c,
            h,
            alpha: lab.alpha,
        }
    }

    /// Convert cylindrical OKLCH back into sRGB.
    #[must_use]
    pub fn from_oklch(lch: Oklch) -> Self {
        let rad = lch.h.to_radians();
        Self::from_oklab(Oklab {
            l: lch.l,
            a: lch.c * rad.cos(),
            b: lch.c * rad.sin(),
            alpha: lch.alpha,
        })
    }

    /// Perceptually uniform shortest-arc OKLCH interpolation (`t` clamped to `[0.0, 1.0]`).
    #[must_use]
    pub fn lerp_oklch(self, other: Self, t: f64) -> Self {
        let t = t.clamp(0.0, 1.0);
        let a = self.to_oklch();
        let b = other.to_oklch();
        let dh = if a.c < 1e-6 || b.c < 1e-6 {
            0.0
        } else {
            let mut d = (b.h - a.h).rem_euclid(360.0);
            if d > 180.0 {
                d -= 360.0;
            }
            d
        };
        let base_h = if a.c < 1e-6 { b.h } else { a.h };
        Self::from_oklch(Oklch {
            l: a.l + (b.l - a.l) * t,
            c: a.c + (b.c - a.c) * t,
            h: (base_h + dh * t).rem_euclid(360.0),
            alpha: a.alpha + (b.alpha - a.alpha) * t,
        })
    }

    #[cfg(feature = "gpui")]
    #[must_use]
    pub fn to_gpui_rgba(self) -> gpui::Rgba {
        gpui::Rgba {
            r: f32::from(self.r) / 255.0,
            g: f32::from(self.g) / 255.0,
            b: f32::from(self.b) / 255.0,
            a: f32::from(self.a) / 255.0,
        }
    }
}

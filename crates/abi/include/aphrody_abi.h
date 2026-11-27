#ifndef APHRODY_ABI_H
#define APHRODY_ABI_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

uint32_t aphrody_abi_version(void);
uint64_t aphrody_wyhash64(const uint8_t *ptr, size_t len, uint64_t seed);
int32_t aphrody_frame_verify(const uint8_t *ptr, size_t len);
uint32_t aphrody_frame_max_size(void);
uint32_t aphrody_rendezvous_pick(const uint8_t *key_ptr, size_t key_len, uint32_t node_count, uint64_t seed);
uint32_t aphrody_craft_theme_contrast_x100(uint32_t fg_rgb, uint32_t bg_rgb);
uint32_t aphrody_craft_oklch_lerp_rgb(uint32_t c1_rgb, uint32_t c2_rgb, uint32_t t_x1000);
int64_t aphrody_craft_frame_diff_pixels(const uint8_t *a_ptr, const uint8_t *b_ptr, size_t byte_len, uint8_t tolerance);
size_t aphrody_craft_ime_window_len(size_t total_utf16, size_t caret_utf16);

#ifdef __cplusplus
}
#endif

#endif /* APHRODY_ABI_H */

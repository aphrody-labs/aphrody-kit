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
uint32_t aphrody_craft_theme_contrast_x100(uint32_t fg_rgb, uint32_t bg_rgb);

#ifdef __cplusplus
}
#endif

#endif /* APHRODY_ABI_H */

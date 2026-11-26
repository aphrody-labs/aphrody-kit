# `@aphrody/abi`

`bun:ffi` bindings for `aphrody-abi` (`aphrody-corelib` + `aphrody-craft-gpui`).

## Usage

```ts
import { openAphrodyAbi } from "@aphrody/abi";

const abi = openAphrodyAbi();
console.log("ABI version:", abi.abiVersion());
abi.close();
```

Resolves `libaphrody_abi` from `APHRODY_ABI_LIB`, `~/.cache/aphrody/prebuilt`, or the local Cargo `target/{release-thin,release,debug}` directory.

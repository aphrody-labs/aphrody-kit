declare module "bun" {
  namespace diff {
    interface CreatePatchOptions {
      oldFileName?: string;
      newFileName?: string;
      oldHeader?: string;
      newHeader?: string;
      context?: number;
    }
    function createPatch(
      oldStr: string,
      newStr: string,
      options?: CreatePatchOptions,
    ): string;
  }
}

export {};

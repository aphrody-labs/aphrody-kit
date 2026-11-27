import { describe, expect, test } from "bun:test";
import { computeNextVersion, promoteChangelog } from "./bump.ts";

describe("guarded workspace bumper (scripts/bump.ts)", () => {
  test("allows patch bumps without --allow-breaking and blocks 0.x minor bumps", () => {
    expect(computeNextVersion("0.5.0", "patch", false)).toBe("0.5.1");
    expect(() => computeNextVersion("0.5.0", "minor", false)).toThrow(
      /--allow-breaking/,
    );
    expect(computeNextVersion("0.5.0", "minor", true)).toBe("0.6.0");
    expect(() => computeNextVersion("1.2.0", "major", false)).toThrow(
      /--allow-breaking/,
    );
    expect(computeNextVersion("1.2.0", "minor", false)).toBe("1.3.0");
  });

  test("refuses empty [Unreleased] and promotes populated entries atomically", () => {
    const empty = `# Changelog\n\n## [Unreleased]\n\n## [0.5.0] - 2026-11-27\n\n### Added\n- x\n`;
    expect(() =>
      promoteChangelog(empty, "0.5.0", "0.5.1", "2026-12-01"),
    ).toThrow(/no entries under/);

    const populated = `# Changelog\n\n## [Unreleased]\n\n### Fixed\n- Hardened ABI check.\n\n## [0.5.0] - 2026-11-27\n\n[Unreleased]: https://github.com/aphrody-labs/aphrody-kit/compare/v0.5.0...HEAD\n`;
    const next = promoteChangelog(populated, "0.5.0", "0.5.1", "2026-12-01");
    expect(next).toContain("## [0.5.1] - 2026-12-01");
    expect(next).toContain(
      "[Unreleased]: https://github.com/aphrody-labs/aphrody-kit/compare/v0.5.1...HEAD",
    );
    expect(next).toContain(
      "[0.5.1]: https://github.com/aphrody-labs/aphrody-kit/compare/v0.5.0...v0.5.1",
    );
  });
});

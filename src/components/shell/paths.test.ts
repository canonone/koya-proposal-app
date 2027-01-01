import { describe, expect, it } from "vitest";
import { initials } from "./paths";

describe("app shell", () => {
  it("builds avatar initials from a name or an email", () => {
    expect(initials("Ada Lovelace")).toBe("AL");
    expect(initials("Ada Byron Lovelace")).toBe("AL");
    expect(initials("ada")).toBe("AD");
    expect(initials("ada.lovelace@example.test")).toBe("AT");
    expect(initials("  ")).toBe("?");
  });
});

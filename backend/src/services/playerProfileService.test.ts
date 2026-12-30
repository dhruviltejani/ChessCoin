import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { updateProfileSchema } from "./playerProfileService.js";

describe("playerProfileService validation schema", () => {
  it("normalizes @ prefix on handle and validates avatarPiece", () => {
    const parsed = updateProfileSchema.parse({
      displayName: "  Dhruvil  ",
      handle: "@dhruvil_99",
      avatarPiece: "king",
    });

    assert.equal(parsed.displayName, "Dhruvil");
    assert.equal(parsed.handle, "dhruvil_99");
    assert.equal(parsed.avatarPiece, "king");
  });

  it("rejects invalid handles, short display names, and unknown chess pieces", () => {
    assert.equal(
      updateProfileSchema.safeParse({
        displayName: "A",
        handle: "dhruvil",
        avatarPiece: "queen",
      }).success,
      false
    );

    assert.equal(
      updateProfileSchema.safeParse({
        displayName: "Dhruvil",
        handle: "bad handle!",
        avatarPiece: "queen",
      }).success,
      false
    );

    assert.equal(
      updateProfileSchema.safeParse({
        displayName: "Dhruvil",
        handle: "dhruvil",
        avatarPiece: "dragon",
      }).success,
      false
    );
  });
});

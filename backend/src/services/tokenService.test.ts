import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { signAuthToken, verifyAuthToken } from "./tokenService.js";

describe("tokenService JWT signing and verification", () => {
  it("signs and verifies a user auth token", () => {
    const token = signAuthToken({
      userId: "11111111-1111-1111-1111-111111111111",
      handle: "grandmaster_x",
      email: "gm@chesscoin.org",
    });

    const decoded = verifyAuthToken(token);
    assert.equal(decoded.userId, "11111111-1111-1111-1111-111111111111");
    assert.equal(decoded.handle, "grandmaster_x");
    assert.equal(decoded.email, "gm@chesscoin.org");
  });

  it("rejects tampered tokens", () => {
    const token = signAuthToken({
      userId: "11111111-1111-1111-1111-111111111111",
      handle: "grandmaster_x",
      email: "gm@chesscoin.org",
    });

    const parts = token.split(".");
    const tampered = `${parts[0]}.${parts[1]}.tampered_sig`;
    assert.throws(() => verifyAuthToken(tampered));
  });
});

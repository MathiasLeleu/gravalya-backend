import test from "node:test";
import assert from "node:assert/strict";

import {
    generateEmailVerificationToken,
    hashEmailVerificationToken,
} from "../src/services/emailVerificationService.js";

test("génère un jeton hexadécimal de 64 caractères", () => {
    const result = generateEmailVerificationToken();

    assert.match(result.token, /^[a-f0-9]{64}$/);
    assert.equal(result.token.length, 64);
});

test("stocke un hash SHA-256 différent du jeton brut", () => {
    const result = generateEmailVerificationToken();

    assert.match(result.tokenHash, /^[a-f0-9]{64}$/);
    assert.notEqual(result.tokenHash, result.token);
    assert.equal(
        hashEmailVerificationToken(result.token),
        result.tokenHash
    );
});

test("fait expirer le jeton après 24 heures", () => {
    const before = Date.now();
    const result = generateEmailVerificationToken();
    const after = Date.now();

    const expectedDuration = 24 * 60 * 60 * 1000;

    assert.ok(
        result.expiresAt.getTime() >= before + expectedDuration
    );
    assert.ok(
        result.expiresAt.getTime() <= after + expectedDuration
    );
});

test("génère des jetons différents à chaque appel", () => {
    const first = generateEmailVerificationToken();
    const second = generateEmailVerificationToken();

    assert.notEqual(first.token, second.token);
    assert.notEqual(first.tokenHash, second.tokenHash);
});

test("refuse les jetons invalides", () => {
    assert.equal(hashEmailVerificationToken(null), null);
    assert.equal(hashEmailVerificationToken(undefined), null);
    assert.equal(hashEmailVerificationToken(""), null);
    assert.equal(hashEmailVerificationToken("123456"), null);
    assert.equal(hashEmailVerificationToken("g".repeat(64)), null);
    assert.equal(hashEmailVerificationToken("a".repeat(63)), null);
});
'use strict';
// bcs_activation_check.js: the same scheme as BCS Store's own activation test
// (bcs-asia/app-store apps/bcs_store/tools/test_activation.js), with a throwaway test keypair - never the real one.
//   node apps/bcs_youtube/test_activation_check.js
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const activation = require('./bcs_activation_check.js');

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const TEST_PUBLIC_KEY = publicKey.export({ type: 'spki', format: 'pem' });

function sign(data) {
    const payload = Buffer.from(JSON.stringify(data), 'utf8');
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(payload);
    signer.end();
    const signature = signer.sign(privateKey);
    return { payload: payload.toString('base64'), signature: signature.toString('base64') };
}

function tmp() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'bcs-yt-activation-'));
}

const realHwid = activation.hwid();

// a car with a valid token for itself: active
{
    const dir = tmp();
    const tokenFile = path.join(dir, 'token.json');
    fs.writeFileSync(tokenFile, JSON.stringify(sign({ product: 'BCS_STORE', hwid: realHwid, vin: 'TEST', issued: 1 })));
    const r = activation.status(path.join(dir, 'data'), path.join(dir, 'settings.json'), TEST_PUBLIC_KEY, tokenFile);
    assert.deepStrictEqual(r, { active: true, reason: 'token' });
}

// a token signed for a different car: invalid, never falls back to legacy even with a settings file already there
{
    const dir = tmp();
    const tokenFile = path.join(dir, 'token.json');
    fs.writeFileSync(tokenFile, JSON.stringify(sign({ product: 'BCS_STORE', hwid: 'someone-elses-hwid', vin: 'TEST', issued: 1 })));
    const settingsFile = path.join(dir, 'settings.json');
    fs.writeFileSync(settingsFile, '{}');
    const r = activation.status(path.join(dir, 'data'), settingsFile, TEST_PUBLIC_KEY, tokenFile);
    assert.deepStrictEqual(r, { active: false, reason: 'invalid' });
}

// no token, no prior settings: a genuinely fresh install stays locked
{
    const dir = tmp();
    const r = activation.status(path.join(dir, 'data'), path.join(dir, 'settings.json'), TEST_PUBLIC_KEY, path.join(dir, 'token.json'));
    assert.deepStrictEqual(r, { active: false, reason: 'missing' });
}

// no token, but this app already has settings on this car (it ran before the check shipped): grandfathered once,
// and the legacy marker it writes makes the next check skip straight to 'legacy' with no settings file needed
{
    const dir = tmp();
    const settingsFile = path.join(dir, 'settings.json');
    fs.writeFileSync(settingsFile, '{}');
    const dataDir = path.join(dir, 'data');
    fs.mkdirSync(dataDir);   // ctx.dataDir always exists already on a real car; the module itself never creates it
    const tokenFile = path.join(dir, 'token.json');
    const r1 = activation.status(dataDir, settingsFile, TEST_PUBLIC_KEY, tokenFile);
    assert.deepStrictEqual(r1, { active: true, reason: 'legacy' });
    assert.ok(fs.existsSync(path.join(dataDir, activation.LEGACY_FILE_NAME)));
    fs.unlinkSync(settingsFile);   // the marker alone is now enough
    const r2 = activation.status(dataDir, settingsFile, TEST_PUBLIC_KEY, tokenFile);
    assert.deepStrictEqual(r2, { active: true, reason: 'legacy' });
}

// a malformed token file: treated as invalid, not missing (present but unreadable means tampered or corrupt, not absent)
{
    const dir = tmp();
    const tokenFile = path.join(dir, 'token.json');
    fs.writeFileSync(tokenFile, 'not json');
    const r = activation.status(path.join(dir, 'data'), path.join(dir, 'settings.json'), TEST_PUBLIC_KEY, tokenFile);
    assert.deepStrictEqual(r, { active: false, reason: 'invalid' });
}

console.log('activation_check: 5 checks pass');

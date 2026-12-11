'use strict';
/* BCS YouTube activation: whether this install is allowed to run.
 *
 * Same scheme as BCS Store's own check (bcs-asia/app-store, src/bcs_activation.js) and the same signed token: the
 * BCS Installer writes one token per car to a shared, root-owned file (TOKEN_FILE below) during activation, and
 * every BCS app on the car - Store, this one, and any future one - verifies the very same bytes against the very
 * same public key. One activation covers every BCS app on the car; if the car is not activated, BCS Store shows its
 * own lock screen and this app shows the same kind of message instead of its normal screens (see main.js).
 *
 * The shared file is NOT this app's own data folder (that is world-readable but owned by whichever app wrote it
 * last under BMW's OAP app host - see native/bcs-youtube-d/ytd.js's comment on /var/opt/public/oap being writable
 * by any installed app). TOKEN_FILE instead lives under /var/opt/bcs-activation/, a directory the BCS Installer
 * creates as root (0755) with the token file at 0644: every app can read it, nothing but the root-run Installer can
 * write it, so another installed app cannot forge or clear the file from under BCS Store's or this app's checks
 * (it could still only make the check fail closed, never fail open: the signature is what actually decides).
 *
 * Grandfathering: an OAP app (this one included) is deployed in place at /var/opt/public/oap/oap_<uid>/ with no
 * mgu-deploy versions/ sibling to compare against (mgu-deploy.js's appHome()/DATA_FOLDERS: only 'data', 'kvs',
 * 'share' persist across an update, 'source' is replaced in place) - so BCS Store's own versions/-folder signal does
 * not exist here. The equivalent already used in this app for "have I run on this car before" is whether its
 * settings file exists yet (main.js/news.js: fs.existsSync(settings.file) tells a first install from an update) -
 * so that is reused here as the one evidence of a prior install, same spirit as BCS Store's hasPriorData(). A fresh
 * install - anywhere that is not this car's own upgrade - has no settings file yet and stays locked.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// The same key BCS Store verifies against (bcs-asia/app-store src/bcs_activation.js) - the matching private key lives
// only in the BCS activation server (bcs-asia/app-store tools/bcs_activation_server/), never in any app or installer.
const PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA6RGDBAU6ISrJdlMJ1LCE
SbdkeDHJcmXpkpuABFteYaWaWtSX63nE9IqKkwKd67QONVA5UrAChD4uDTMi8+bg
nHseqTYI5tPtyfFDDxlABYv0ebAkdglainrHqPETgsAtFeheeIgfE4qtNb92U1YL
uzMpzIoJrlEkPZh/vbYo0qJdnRG2LsuwWgnpF/6R5XE9nlPBNIlEcPxN1pVna4Lx
D7+69DW7IyddpHTgF2z4w23+U1LLwalfLVSqvVNdWIAM4AZEiSV2UZRtLb6YmnOr
lt50HRElRd6av9IEtqFaCyCjfMgWUmoTShHu9cWuPlM8pVoa3pYYuAIcmm2U6aIn
7QIDAQAB
-----END PUBLIC KEY-----
`;

// The shared token every BCS app on the car reads (env override: tests, and MGU_BCS_ACTIVATION for a bench car
// whose Installer step writes somewhere else while testing).
const TOKEN_FILE = process.env.MGU_BCS_ACTIVATION || '/var/opt/bcs-activation/token.json';
const LEGACY_FILE_NAME = 'activation-legacy';   // written under this app's own ctx.dataDir, same idea as BCS Store's

function readFile(file) {
    try {
        return fs.readFileSync(file, 'utf8');
    } catch (e) {
        return null;
    }
}

/* This car's hardware id - the same value BCS Store's token is issued for (its own bcs_activation.js: hwid()). */
function hwid() {
    try {
        return crypto.createHash('sha256').update(fs.readFileSync('/etc/machine-id', 'utf8').trim()).digest('hex');
    } catch (e) {
        return '';
    }
}

function parseEnvelope(raw) {
    let envelope;
    try {
        envelope = JSON.parse(raw);
    } catch (e) {
        return null;
    }
    if (!envelope || typeof envelope.payload !== 'string' || typeof envelope.signature !== 'string') {
        return null;
    }
    return envelope;
}

/* The envelope's payload once its signature verifies against publicKeyPem, else null. publicKeyPem: the real key
 * unless given, which tools/test_activation_check.js does with a throwaway test keypair. */
function verifyPayload(envelope, publicKeyPem) {
    try {
        const payload = Buffer.from(envelope.payload, 'base64');
        const signature = Buffer.from(envelope.signature, 'base64');
        const verifier = crypto.createVerify('RSA-SHA256');
        verifier.update(payload);
        verifier.end();
        if (!verifier.verify(publicKeyPem, signature)) {
            return null;
        }
        const data = JSON.parse(payload.toString('utf8'));
        if (!data || data.product !== 'BCS_STORE' || typeof data.hwid !== 'string' || !data.hwid) {
            return null;
        }
        return data;
    } catch (e) {
        return null;
    }
}

/* Whether this install may run: { active, reason }. reason is 'token' (a valid token for this car), 'legacy'
 * (grandfathered - this app was already running on this car before the check shipped), or why not: 'missing' (no
 * token and nothing to grandfather) or 'invalid' (a token file present but wrong - never falls back to legacy: a
 * car given a bad token stays locked, it does not quietly pass as grandfathered). dataDir/settingsFile come from
 * ctx (main.js); publicKeyPem/tokenFile are overridden only by tools/test_activation_check.js. */
function status(dataDir, settingsFile, publicKeyPem, tokenFile) {
    if (process.env.BCS_ACTIVATION_TEST === '1' && !publicKeyPem) {
        return { active: true, reason: 'test' };
    }
    const key = publicKeyPem || PUBLIC_KEY_PEM;
    const raw = readFile(tokenFile || TOKEN_FILE);
    if (raw !== null) {
        const envelope = parseEnvelope(raw);
        const data = envelope && verifyPayload(envelope, key);
        if (data && data.hwid === hwid()) {
            return { active: true, reason: 'token' };
        }
        return { active: false, reason: 'invalid' };
    }
    const legacyPath = path.join(dataDir, LEGACY_FILE_NAME);
    if (fs.existsSync(legacyPath)) {
        return { active: true, reason: 'legacy' };
    }
    if (fs.existsSync(settingsFile)) {
        try {
            fs.writeFileSync(legacyPath, String(Math.floor(Date.now() / 1000)));
            return { active: true, reason: 'legacy' };
        } catch (e) {
            // could not be written: treated as missing below, tried again next launch
        }
    }
    return { active: false, reason: 'missing' };
}

module.exports = { status, hwid, parseEnvelope, verifyPayload, PUBLIC_KEY_PEM, TOKEN_FILE, LEGACY_FILE_NAME };

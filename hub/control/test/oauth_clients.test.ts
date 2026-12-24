//  The hub's two OAuth clients, byte for byte: an account's server knows a
//  client by its id, so one written another way would lose the sessions kept
import assert from 'node:assert/strict';
import test from 'node:test';
import { makeConfig } from '../src/config.ts';
import { hubAccountMetadata } from '../src/hub_account.ts';
import { clientMetadata } from '../src/signin.ts';

const local = makeConfig({ domain: 'hub.example', site: { publicUrl: 'http://127.0.0.1:7200' } } as never);
const live = makeConfig({ domain: 'hub.example', site: { publicUrl: 'https://hub.example' } } as never);

const both = {
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    dpop_bound_access_tokens: true,
};
const loopback = { ...both, token_endpoint_auth_method: 'none', application_type: 'native' };
const web = {
    ...both,
    client_uri: 'https://hub.example',
    application_type: 'web',
    token_endpoint_auth_method: 'private_key_jwt',
    token_endpoint_auth_signing_alg: 'ES256',
    jwks_uri: 'https://hub.example/oauth/jwks.json',
};

test('sign-in, on this computer and at its own address', () => {
    assert.deepEqual(clientMetadata(local), {
        ...loopback,
        client_id: 'http://localhost?redirect_uri=http%3A%2F%2F127.0.0.1%3A7200%2Foauth%2Fcallback&scope=atproto',
        redirect_uris: ['http://127.0.0.1:7200/oauth/callback'],
        scope: 'atproto',
    });
    assert.deepEqual(clientMetadata(live), {
        ...web,
        client_id: 'https://hub.example/oauth/client-metadata.json',
        client_name: 'hub.example',
        redirect_uris: ['https://hub.example/oauth/callback'],
        scope: 'atproto',
    });
});

test("the hub's own account, on this computer and at its own address", () => {
    const here = hubAccountMetadata(local);
    assert.deepEqual(here, {
        ...loopback,
        client_id: `http://localhost?redirect_uri=http%3A%2F%2F127.0.0.1%3A${local.hubAccount.callbackPort}%2Fcallback&scope=atproto%20include%3Anexus.cyberspace.authHub`,
        redirect_uris: [`http://127.0.0.1:${local.hubAccount.callbackPort}/callback`],
        scope: 'atproto include:nexus.cyberspace.authHub',
    });
    assert.deepEqual(hubAccountMetadata(live), {
        ...web,
        client_id: 'https://hub.example/oauth/hub-account/client-metadata.json',
        client_name: "hub.example: the hub's own account",
        redirect_uris: ['https://hub.example/oauth/hub-account/callback'],
        scope: here.scope,
    });
});

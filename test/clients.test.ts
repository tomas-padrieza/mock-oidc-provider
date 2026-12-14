import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, it } from 'node:test';
import express from 'express';
import Provider from 'oidc-provider';

process.env.ISSUER = 'http://localhost:3000';
process.env.CLIENT_ID = 'startup-client';
process.env.CLIENT_SECRET = 'startup-secret';
process.env.REDIRECT_URIS = 'http://localhost:8080/callback';
process.env.POST_LOGOUT_REDIRECT_URIS = 'http://localhost:8080/signed-out?source=logout';
process.env.ACCESS_TOKEN_TTL = '900';
process.env.ID_TOKEN_TTL = '1200';
process.env.REFRESH_TOKEN_TTL = '86400';

const { config } = await import('../src/config');
const { saveClient } = await import('../src/clients');
const { env } = await import('../src/env');
const { default: routes } = await import('../src/routes');
const { createMockAccount } = await import('../src/accounts');

const startupClient = {
    client_id: env.CLIENT_ID,
    client_secret: env.CLIENT_SECRET,
    redirect_uris: env.REDIRECT_URIS,
    post_logout_redirect_uris: env.POST_LOGOUT_REDIRECT_URIS,
};
const newClient = {
    client_id: 'new-client',
    client_secret: 'new-secret',
    redirect_uris: ['http://localhost:8080/new-callback'],
};

describe('client management', () => {
    let provider: Provider;
    let server: Server;
    let baseUrl: string;

    beforeEach(async () => {
        provider = new Provider(env.ISSUER, config);
        await saveClient(provider, startupClient);
        const app = express();
        app.use(express.json());
        routes(app, provider);
        app.use(provider.callback());
        server = app.listen(0, '127.0.0.1');
        await new Promise<void>((resolve) => server.once('listening', resolve));
        const address = server.address();
        assert.ok(address && typeof address !== 'string');
        baseUrl = `http://127.0.0.1:${address.port}`;
    });

    afterEach(async () => {
        await new Promise<void>((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
        });
    });

    async function request(method: string, path: string, data?: unknown) {
        return fetch(`${baseUrl}${path}`, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: data === undefined ? undefined : JSON.stringify(data),
        });
    }

    async function tokenError(clientId: string, secret: string) {
        const response = await fetch(`${baseUrl}/token`, {
            method: 'POST',
            headers: {
                Authorization: `Basic ${Buffer.from(`${clientId}:${secret}`).toString('base64')}`,
                'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: new URLSearchParams({
                grant_type: 'authorization_code',
                code: 'nonexistent-code',
                redirect_uri: newClient.redirect_uris[0],
            }),
        });
        return (await response.json()).error;
    }

    async function authorize(clientId: string, redirectUri: string) {
        const params = new URLSearchParams({
            client_id: clientId,
            redirect_uri: redirectUri,
            response_type: 'code',
            scope: 'openid',
            prompt: 'none',
            code_challenge: 'a'.repeat(43),
            code_challenge_method: 'S256',
        });
        return fetch(`${baseUrl}/auth?${params}`, { redirect: 'manual' });
    }

    async function loginBrowser() {
        const cookies = new Map<string, string>();
        async function browserRequest(path: string, init: RequestInit = {}) {
            const url = new URL(path, baseUrl);
            const response = await fetch(`${baseUrl}${url.pathname}${url.search}`, {
                ...init,
                redirect: 'manual',
                headers: {
                    ...init.headers,
                    Cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
                },
            });
            for (const cookie of response.headers.getSetCookie()) {
                const pair = cookie.split(';')[0];
                const separator = pair.indexOf('=');
                cookies.set(pair.slice(0, separator), pair.slice(separator + 1));
            }
            return response;
        }

        createMockAccount({
            sub: 'logout-user',
            username: 'logout-user',
            password: 'password',
            email: 'logout@example.com',
            firstName: 'Logout',
            lastName: 'User',
            roles: ['user'],
        });
        const verifier = 'v'.repeat(43);
        const params = new URLSearchParams({
            client_id: startupClient.client_id,
            redirect_uri: startupClient.redirect_uris[0],
            response_type: 'code',
            scope: 'openid',
            code_challenge: createHash('sha256').update(verifier).digest('base64url'),
            code_challenge_method: 'S256',
        });
        const authorization = await browserRequest(`/auth?${params}`);
        assert.equal(authorization.status, 303);
        const interaction = authorization.headers.get('location');
        assert.ok(interaction);
        const login = await browserRequest(`${interaction}/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ login: 'logout-user', password: 'password' }),
        });
        assert.equal(login.status, 303);
        const resume = login.headers.get('location');
        assert.ok(resume);
        const result = await browserRequest(resume);
        assert.equal(result.status, 303);
        const callback = result.headers.get('location');
        assert.ok(callback);
        const code = new URL(callback).searchParams.get('code');
        assert.ok(code);
        const idToken = await requestToken(code, verifier);
        const sessionId = cookies.get(provider.cookieName('session'));
        assert.ok(sessionId);
        return { browserRequest, idToken, sessionId };
    }

    async function requestToken(code: string, verifier: string) {
        const response = await fetch(`${baseUrl}/token`, {
            method: 'POST',
            headers: {
                Authorization: `Basic ${Buffer.from(`${startupClient.client_id}:${startupClient.client_secret}`).toString('base64')}`,
                'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: new URLSearchParams({
                grant_type: 'authorization_code',
                code,
                code_verifier: verifier,
                redirect_uri: startupClient.redirect_uris[0],
            }),
        });
        assert.equal(response.status, 200);
        const token = await response.json();
        assert.ok(typeof token.id_token === 'string');
        return token.id_token;
    }

    it('discovers native logout and ends the shared session with a registered return URL and state', async () => {
        const discovery = await fetch(`${baseUrl}/.well-known/openid-configuration`);
        assert.equal(discovery.status, 200);
        const metadata = await discovery.json();
        assert.equal(metadata.end_session_endpoint, `${baseUrl}/session/end`);
        assert.equal(metadata.backchannel_logout_supported, undefined);

        await saveClient(provider, newClient);
        const { browserRequest, idToken, sessionId } = await loginBrowser();
        const session = await provider.Session.find(sessionId);
        assert.equal(session?.accountId, 'logout-user');

        async function silentAuthorization(clientId: string, redirectUri: string) {
            const response = await browserRequest(
                `/auth?${new URLSearchParams({
                    client_id: clientId,
                    redirect_uri: redirectUri,
                    response_type: 'code',
                    scope: 'openid',
                    prompt: 'none',
                    code_challenge: 'a'.repeat(43),
                    code_challenge_method: 'S256',
                })}`,
            );
            assert.equal(response.status, 303);
            const location = response.headers.get('location');
            assert.ok(location);
            return new URL(location).searchParams;
        }
        assert.ok(
            (await silentAuthorization(newClient.client_id, newClient.redirect_uris[0])).get(
                'code',
            ),
        );

        const state = 'logout state + & /';
        const logout = await browserRequest(
            `/session/end?${new URLSearchParams({
                id_token_hint: idToken,
                post_logout_redirect_uri: startupClient.post_logout_redirect_uris[0],
                state,
            })}`,
        );
        assert.equal(logout.status, 200);
        const html = await logout.text();
        const xsrf = html.match(/name="xsrf" value="([^"]+)"/)?.[1];
        assert.ok(xsrf);
        assert.equal((await provider.Session.find(sessionId))?.accountId, 'logout-user');

        const invalidConfirmation = await browserRequest('/session/end/confirm', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ xsrf: 'invalid', logout: 'yes' }),
        });
        assert.equal(invalidConfirmation.status, 400);
        assert.equal((await provider.Session.find(sessionId))?.accountId, 'logout-user');

        const confirmation = await browserRequest('/session/end/confirm', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ xsrf, logout: 'yes' }),
        });
        assert.equal(confirmation.status, 303);
        const location = confirmation.headers.get('location');
        assert.ok(location);
        const returned = new URL(location);
        assert.equal(returned.origin + returned.pathname, 'http://localhost:8080/signed-out');
        assert.equal(returned.searchParams.get('source'), 'logout');
        assert.equal(returned.searchParams.get('state'), state);
        assert.equal(await provider.Session.find(sessionId), undefined);
        for (const client of [startupClient, newClient]) {
            assert.equal(
                (await silentAuthorization(client.client_id, client.redirect_uris[0])).get('error'),
                'login_required',
            );
        }
    });

    it('supports client_id logout without an active session and a local success page without a return URL', async () => {
        for (const returnUri of [startupClient.post_logout_redirect_uris[0], undefined]) {
            const params = new URLSearchParams({ client_id: startupClient.client_id });
            if (returnUri) params.set('post_logout_redirect_uri', returnUri);
            const logout = await fetch(`${baseUrl}/session/end?${params}`);
            assert.equal(logout.status, 200);
            const html = await logout.text();
            const xsrf = html.match(/name="xsrf" value="([^"]+)"/)?.[1];
            assert.ok(xsrf);
            const cookie = logout.headers
                .getSetCookie()
                .map((value) => value.split(';')[0])
                .join('; ');
            const confirmation = await fetch(`${baseUrl}/session/end/confirm`, {
                method: 'POST',
                redirect: 'manual',
                headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({ xsrf, logout: 'yes' }),
            });
            assert.equal(confirmation.status, 303);
            assert.equal(
                confirmation.headers.get('location'),
                returnUri ?? `${baseUrl}/session/end/success`,
            );
        }
    });

    it('rejects unregistered logout return URLs without redirecting or ending the session', async () => {
        const { browserRequest, idToken, sessionId } = await loginBrowser();
        for (const [name, value] of [
            ['client_id', startupClient.client_id],
            ['id_token_hint', idToken],
        ]) {
            const response = await browserRequest(
                `/session/end?${new URLSearchParams({
                    [name]: value,
                    post_logout_redirect_uri: 'http://localhost:8080/unregistered',
                })}`,
            );
            assert.equal(response.status, 400);
            assert.equal(response.headers.get('location'), null);
            assert.match(await response.text(), /post_logout_redirect_uri not registered/);
            assert.equal((await provider.Session.find(sessionId))?.accountId, 'logout-user');
        }
    });

    it('creates, preserves, replaces and clears API-managed logout return URLs', async () => {
        const first = 'http://localhost:8080/first';
        const second = 'http://localhost:8080/second';
        assert.equal(
            (
                await request('POST', '/client', {
                    ...newClient,
                    post_logout_redirect_uris: [first],
                })
            ).status,
            201,
        );
        assert.ok(
            (await provider.Client.find(newClient.client_id))?.postLogoutRedirectUriAllowed(first),
        );
        assert.equal(
            (await request('PUT', `/client/${newClient.client_id}`, { client_secret: 'changed' }))
                .status,
            200,
        );
        assert.ok(
            (await provider.Client.find(newClient.client_id))?.postLogoutRedirectUriAllowed(first),
        );
        assert.equal(
            (
                await request('PUT', `/client/${newClient.client_id}`, {
                    post_logout_redirect_uris: [second],
                })
            ).status,
            200,
        );
        const client = await provider.Client.find(newClient.client_id);
        assert.ok(client?.postLogoutRedirectUriAllowed(second));
        assert.equal(client?.postLogoutRedirectUriAllowed(first), false);
        assert.equal(
            (
                await request('PUT', `/client/${newClient.client_id}`, {
                    post_logout_redirect_uris: [],
                })
            ).status,
            200,
        );
        assert.equal(
            (await provider.Client.find(newClient.client_id))?.postLogoutRedirectUriAllowed(second),
            false,
        );
        assert.ok(
            (await provider.Client.find(startupClient.client_id))?.postLogoutRedirectUriAllowed(
                startupClient.post_logout_redirect_uris[0],
            ),
        );
    });

    it('creates a client that is immediately usable by OIDC', async () => {
        const response = await request('POST', '/client', newClient);
        assert.equal(response.status, 201);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        assert.deepEqual(await response.json(), { success: true, client_id: newClient.client_id });
        const client = await provider.Client.find(newClient.client_id);
        assert.ok(client);
        assert.ok(client.compareClientSecret(newClient.client_secret));
        assert.ok(client.redirectUriAllowed(newClient.redirect_uris[0]));
        assert.ok(client.grantTypeAllowed('authorization_code'));
        assert.equal(
            await tokenError(newClient.client_id, newClient.client_secret),
            'invalid_grant',
        );
        assert.equal(await tokenError(newClient.client_id, 'wrong-secret'), 'invalid_client');
        const authorization = await authorize(newClient.client_id, newClient.redirect_uris[0]);
        assert.equal(authorization.status, 303);
        assert.ok(authorization.headers.get('location')?.startsWith(newClient.redirect_uris[0]));
    });

    it('updates the startup client and invalidates cached secrets and redirect URIs', async () => {
        await provider.Client.find(startupClient.client_id);
        const response = await request('PUT', `/client/${startupClient.client_id}`, {
            client_secret: newClient.client_secret,
            redirect_uris: newClient.redirect_uris,
        });
        assert.equal(response.status, 200);
        const client = await provider.Client.find(startupClient.client_id);
        assert.ok(client);
        assert.ok(client.compareClientSecret(newClient.client_secret));
        assert.equal(client.compareClientSecret(startupClient.client_secret), false);
        assert.ok(client.redirectUriAllowed(newClient.redirect_uris[0]));
        assert.equal(client.redirectUriAllowed(startupClient.redirect_uris[0]), false);
        assert.equal(
            await tokenError(startupClient.client_id, newClient.client_secret),
            'invalid_grant',
        );
        assert.equal(
            await tokenError(startupClient.client_id, startupClient.client_secret),
            'invalid_client',
        );
        assert.equal(
            (await authorize(startupClient.client_id, startupClient.redirect_uris[0])).status,
            400,
        );
        const authorization = await authorize(startupClient.client_id, newClient.redirect_uris[0]);
        assert.equal(authorization.status, 303);
        assert.ok(authorization.headers.get('location')?.startsWith(newClient.redirect_uris[0]));
    });

    it('renames and deletes clients, including the startup client', async () => {
        const renamed = 'renamed-client';
        assert.equal(
            (await request('PUT', `/client/${startupClient.client_id}`, { client_id: renamed }))
                .status,
            200,
        );
        assert.equal(await provider.Client.find(startupClient.client_id), undefined);
        const client = await provider.Client.find(renamed);
        assert.ok(client);
        assert.ok(client.compareClientSecret(startupClient.client_secret));
        assert.equal((await request('DELETE', `/client/${renamed}`)).status, 200);
        assert.equal(await provider.Client.find(renamed), undefined);
        assert.equal(await tokenError(renamed, startupClient.client_secret), 'invalid_client');
        assert.equal((await request('DELETE', `/client/${renamed}`)).status, 404);
        assert.equal((await request('POST', '/client', startupClient)).status, 201);
        assert.equal((await request('DELETE', `/client/${startupClient.client_id}`)).status, 200);
        assert.equal(await provider.Client.find(startupClient.client_id), undefined);
    });

    it('rejects duplicate IDs and missing clients without changing existing clients', async () => {
        assert.equal((await request('POST', '/client', startupClient)).status, 409);
        assert.equal((await request('POST', '/client', newClient)).status, 201);
        assert.equal(
            (
                await request('PUT', `/client/${startupClient.client_id}`, {
                    client_id: newClient.client_id,
                })
            ).status,
            409,
        );
        assert.equal(
            (await request('PUT', '/client/missing', { client_secret: 'secret' })).status,
            404,
        );
        assert.equal((await request('DELETE', '/client/missing')).status, 404);
        assert.ok(
            (await provider.Client.find(startupClient.client_id))?.compareClientSecret(
                startupClient.client_secret,
            ),
        );
    });

    it('rejects malformed or invalid metadata and leaves the original client intact', async () => {
        for (const data of [
            {},
            { ...newClient, client_id: '' },
            { ...newClient, client_secret: '' },
            { ...newClient, redirect_uris: [] },
            { ...newClient, redirect_uris: 'http://localhost/callback' },
            { ...newClient, redirect_uris: ['not-a-url'] },
            { ...newClient, redirect_uris: ['http://localhost/callback#fragment'] },
            { ...newClient, grant_types: ['client_credentials'] },
            { ...newClient, post_logout_redirect_uris: 'http://localhost:8080/' },
            { ...newClient, post_logout_redirect_uris: ['not-a-url'] },
            { ...newClient, post_logout_redirect_uris: ['http://localhost:8080/#fragment'] },
        ]) {
            assert.equal((await request('POST', '/client', data)).status, 400);
        }
        for (const data of [
            {},
            { client_id: '' },
            { client_secret: '' },
            { redirect_uris: [] },
            { redirect_uris: ['http://localhost/callback#fragment'] },
            { post_logout_redirect_uris: ['http://localhost:8080/#fragment'] },
        ]) {
            assert.equal(
                (await request('PUT', `/client/${startupClient.client_id}`, data)).status,
                400,
            );
        }
        assert.ok(
            (await provider.Client.find(startupClient.client_id))?.compareClientSecret(
                startupClient.client_secret,
            ),
        );
        assert.equal(await provider.Client.find(newClient.client_id), undefined);
    });

    it('restores only the environment client when the provider restarts', async () => {
        await request('POST', '/client', newClient);
        await request('DELETE', `/client/${startupClient.client_id}`);
        const restarted = new Provider(env.ISSUER, config);
        await saveClient(restarted, startupClient);
        assert.equal(await restarted.Client.find(newClient.client_id), undefined);
        const client = await restarted.Client.find(startupClient.client_id);
        assert.ok(client);
        assert.ok(client.compareClientSecret(startupClient.client_secret));
        assert.ok(client.redirectUriAllowed(startupClient.redirect_uris[0]));
    });
});

describe('token lifetime configuration', () => {
    it('applies configured token TTLs in seconds', () => {
        assert.deepEqual(config.ttl, {
            AccessToken: 900,
            IdToken: 1200,
            RefreshToken: 86400,
        });
    });
});

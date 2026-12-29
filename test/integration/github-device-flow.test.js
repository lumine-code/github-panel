import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import https from "node:https";
import { Readable } from "node:stream";
import {
  requestDeviceCode,
  pollForAccessToken,
  DeviceFlowError,
  getClientId,
  DEFAULT_OAUTH_CLIENT_ID,
  OAUTH_CREDENTIAL_KIND,
  refreshAccessToken,
} from "../../lib/models/github-device-flow.js";

const endpoint = { getWebRoot: () => "https://enterprise.example.invalid" };
const instant = () => Promise.resolve();

describe("github device flow", () => {
  function mockRequests(t, responses, statusCode = 200) {
    const requests = [];
    t.mock.method(https, "request", (url, options, onResponse) => {
      const request = new EventEmitter();
      request.end = (body) => {
        const data = responses[requests.length];
        requests.push({ url: url.href, body: JSON.parse(body), options });
        const text = typeof data === "string" ? data : JSON.stringify(data);
        const reply = Readable.from([text.slice(0, 3), text.slice(3)]);
        reply.statusCode = statusCode;
        onResponse(reply);
      };
      return request;
    });
    return requests;
  }

  it("requests a device + user code", async (t) => {
    const requests = mockRequests(t, [
      {
        device_code: "dc",
        user_code: "ABCD-1234",
        verification_uri: "https://github.com/login/device",
        interval: 5,
        expires_in: 900,
      },
    ]);
    const data = await requestDeviceCode({ endpoint, clientId: "cid" });
    assert.equal(data.user_code, "ABCD-1234");
    assert.equal(requests[0].url, `${endpoint.getWebRoot()}/login/device/code`);
    assert.equal(requests[0].body.scope, "repo read:org user:email offline_access");
    assert.equal(requests[0].options.method, "POST");
    assert.equal(requests[0].options.headers.Accept, "application/json");
  });

  it("throws a DeviceFlowError when the device-code request errors", async (t) => {
    mockRequests(t, [{ error: "unauthorized_client", error_description: "bad client" }], 400);
    let error = null;
    try {
      await requestDeviceCode({ endpoint, clientId: "cid" });
    } catch (e) {
      error = e;
    }
    assert.equal(error instanceof DeviceFlowError, true);
    assert.equal(error.message, "bad client");
  });

  it("polls past authorization_pending until the token is issued", async (t) => {
    mockRequests(t, [
      { error: "authorization_pending" },
      { error: "authorization_pending" },
      { access_token: "gho_token" },
    ]);
    const credential = await pollForAccessToken({
      endpoint,
      clientId: "cid",
      deviceCode: "dc",
      interval: 1,
      poll: instant,
    });
    assert.deepEqual(credential, {
      kind: OAUTH_CREDENTIAL_KIND,
      accessToken: "gho_token",
      refreshToken: null,
      expiresAt: null,
      refreshTokenExpiresAt: null,
      clientId: "cid",
      tokenUrl: `${endpoint.getWebRoot()}/login/oauth/access_token`,
    });
  });

  it("keeps the refresh token and both expirations returned by GitHub", async (t) => {
    const startedAt = Date.now();
    mockRequests(t, [
      {
        access_token: "gho_access",
        expires_in: 28_800,
        refresh_token: "ghr_refresh",
        refresh_token_expires_in: 15_897_600,
      },
    ]);
    const credential = await pollForAccessToken({
      endpoint,
      clientId: "cid",
      deviceCode: "dc",
      interval: 1,
      poll: instant,
    });

    assert.equal(credential.accessToken, "gho_access");
    assert.equal(credential.refreshToken, "ghr_refresh");
    assert.ok(credential.expiresAt >= startedAt + 28_800_000);
    assert.ok(credential.refreshTokenExpiresAt >= startedAt + 15_897_600_000);
  });

  it("rotates a Device Flow credential without a client secret", async (t) => {
    const requests = mockRequests(t, [
      {
        access_token: "gho_next",
        expires_in: 28_800,
        refresh_token: "ghr_next",
        refresh_token_expires_in: 15_897_600,
      },
    ]);

    const credential = await refreshAccessToken({
      kind: OAUTH_CREDENTIAL_KIND,
      accessToken: "gho_old",
      refreshToken: "ghr_old",
      expiresAt: 1,
      refreshTokenExpiresAt: Date.now() + 10_000,
      clientId: "cid",
      tokenUrl: `${endpoint.getWebRoot()}/login/oauth/access_token`,
    });

    assert.equal(requests[0].url, `${endpoint.getWebRoot()}/login/oauth/access_token`);
    assert.deepEqual(requests[0].body, {
      client_id: "cid",
      grant_type: "refresh_token",
      refresh_token: "ghr_old",
    });
    assert.equal(credential.accessToken, "gho_next");
    assert.equal(credential.refreshToken, "ghr_next");
  });

  it("maps access_denied to a DeviceFlowError", async (t) => {
    mockRequests(t, [{ error: "access_denied" }]);
    let message = null;
    try {
      await pollForAccessToken({ endpoint, clientId: "cid", deviceCode: "dc", poll: instant });
    } catch (e) {
      message = e.message;
    }
    assert.match(message, /denied/i);
  });

  it("refuses redirects and never posts a refresh token to another route", async (t) => {
    const requests = mockRequests(t, [{}], 307);
    const refresh = (tokenUrl) =>
      refreshAccessToken({ tokenUrl, clientId: "cid", refreshToken: "test-refresh" });
    const route = "/login/oauth/access_token";
    await assert.rejects(refresh("http://example.invalid" + route), /Invalid GitHub/);
    await assert.rejects(refresh("https://example.invalid/another-route"), /Invalid GitHub/);
    await assert.rejects(refresh("https://example.invalid" + route + "?next=1"), /Invalid GitHub/);
    assert.equal(requests.length, 0);
    await assert.rejects(refresh(endpoint.getWebRoot() + route), /redirected/);
    assert.equal(requests.length, 1);
  });

  it("rejects malformed or oversized responses without exposing their contents", async (t) => {
    mockRequests(t, ["private response", "x".repeat(65537)]);
    const start = () => requestDeviceCode({ endpoint, clientId: "cid" });
    await assert.rejects(start, { message: "GitHub returned an invalid sign-in response." });
    await assert.rejects(start, { message: "GitHub's sign-in response was too large." });
  });

  it("sends no token request when cancelled during the polling interval", async (t) => {
    const calls = mockRequests(t, []);
    const controller = new AbortController();
    await assert.rejects(
      pollForAccessToken({
        endpoint,
        clientId: "cid",
        deviceCode: "dc",
        signal: controller.signal,
        poll: async () => controller.abort(),
      }),
      /cancelled/,
    );
    assert.equal(calls.length, 0);
  });

  it("resolves the client id from config, falling back to the built-in default", () => {
    assert.equal(getClientId(), DEFAULT_OAUTH_CLIENT_ID);
    lumine.config.set("github-panel.oauthClientId", "cfg-id");
    try {
      assert.equal(getClientId(), "cfg-id");
    } finally {
      lumine.config.set("github-panel.oauthClientId", "");
    }
  });
});

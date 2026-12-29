/** @babel */
/** @jsx h */
import View, { h } from "../etch/view.js";
import { autobind } from "../helpers.js";
import { INSUFFICIENT } from "../shared/token-status.js";
import { DOTCOM } from "../models/endpoint.js";
import {
  getClientId,
  requestDeviceCode,
  pollForAccessToken,
  DeviceFlowError,
} from "../models/github-device-flow.js";
export default class GithubLoginView extends View {
  static defaultProps = {
    onLogin: (token) => {},
    tokenStatus: Symbol(),
    endpoint: DOTCOM,
  };
  constructor(props, context) {
    super(props, context);
    autobind(
      this,
      "startDeviceFlow",
      "cancelDeviceFlow",
      "showTokenInput",
      "backToStart",
      "handleSubmitToken",
      "handleSubmitTokenClick",
      "handleTokenChange",
    );
    // mode: "start" | "device" | "token"
    this.state = {
      mode: "start",
      deviceData: null,
      error: null,
      token: "",
    };
    this.abortController = null;
    this.initialize();
  }
  willDestroy() {
    if (this.abortController) {
      this.abortController.abort();
    }
  }
  render() {
    let subview;
    if (this.state.mode === "device") {
      subview = this.renderDeviceFlow();
    } else if (this.state.mode === "token") {
      subview = this.renderTokenInput();
    } else {
      subview = this.renderStart();
    }
    return <div className="github-panel-GithubLoginView">{subview}</div>;
  }
  renderStart() {
    return (
      <div className="github-panel-GithubLoginView-Subview">
        <div className="github-panel-LargeIcon icon icon-mark-github" />
        <h1>Log in to GitHub</h1>
        {(
          Array.isArray(this.props.children) ? this.props.children.length > 0 : this.props.children
        ) ? (
          this.props.children
        ) : (
          <div className="initialize-repo-description">
            <span>Log in to GitHub to access PR information and more!</span>
          </div>
        )}
        <button onClick={this.startDeviceFlow} className="btn btn-primary icon icon-octoface">
          Sign in with GitHub
        </button>
        <p>
          <a className="github-panel-GithubLoginView-tokenLink" onClick={this.showTokenInput}>
            Sign in with a personal access token instead
          </a>
        </p>
      </div>
    );
  }
  renderDeviceFlow() {
    const { deviceData, error } = this.state;
    let body;
    if (error) {
      body = (
        <div className="error-messages">
          <span>{error}</span>
        </div>
      );
    } else if (deviceData) {
      body = (
        <div className="github-panel-GithubLoginView-device">
          <p>
            Enter this code at{" "}
            <a href={deviceData.verification_uri}>{deviceData.verification_uri}</a>:
          </p>
          <div className="github-panel-GithubLoginView-userCode">
            <code>{deviceData.user_code}</code>
            <button
              className="btn icon icon-clippy"
              onClick={() => lumine.clipboard.write(deviceData.user_code)}
            >
              Copy
            </button>
          </div>
          <p>
            <span className="github-panel-Spinner loading-indicator" /> Waiting for you to authorize
            in the browser…
          </p>
        </div>
      );
    } else {
      body = (
        <p>
          <span className="github-panel-Spinner loading-indicator" /> Requesting a code…
        </p>
      );
    }
    return (
      <div className="github-panel-GithubLoginView-Subview">
        <div className="github-panel-LargeIcon icon icon-mark-github" />
        <h1>Sign in with GitHub</h1>
        {body}
        <button onClick={this.cancelDeviceFlow} className="btn icon icon-remove-close">
          {error ? "Back" : "Cancel"}
        </button>
      </div>
    );
  }
  renderTokenHint() {
    if (this.props.tokenStatus === INSUFFICIENT) {
      return (
        <span>
          Hint: Entered token has insufficient scopes. Update the scopes on your token and try
          again. See Dev Tools console for details.
        </span>
      );
    }
  }
  renderTokenInput() {
    return (
      <form className="github-panel-GithubLoginView-Subview" onSubmit={this.handleSubmitToken}>
        <div className="github-panel-LargeIcon icon icon-mark-github" />
        <h1>Enter Token</h1>
        <ol>
          <li>
            Visit{" "}
            <a href="https://github.com/settings/tokens/new?scopes=repo,workflow,user:email,read:org&description=Lumine%20github-panel">
              github.com/settings/tokens
            </a>{" "}
            to generate a new Personal Access Token (classic).
          </li>
          <li>
            Ensure it has the following permissions: <code>repo</code>, <code>workflow</code>,{" "}
            <code>read:org</code>, and <code>user:email</code>.
          </li>
          <li>Enter the token below:</li>
        </ol>

        {this.renderTokenHint()}

        <input
          type="text"
          className="input-text native-key-bindings"
          placeholder="Enter your token..."
          value={this.state.token}
          onChange={this.handleTokenChange}
        />
        <ul>
          <li>
            <button type="button" onClick={this.backToStart} className="btn icon icon-remove-close">
              Back
            </button>
          </li>
          <li>
            <button
              type="submit"
              onClick={this.handleSubmitTokenClick}
              className="btn btn-primary icon icon-check"
            >
              Login
            </button>
          </li>
        </ul>
      </form>
    );
  }
  async startDeviceFlow() {
    const clientId = getClientId();
    if (!clientId) {
      // OAuth isn't configured (no client id); fall back to token entry.
      this.updateState({
        mode: "token",
        error: null,
      });
      return;
    }
    const controller = new AbortController();
    this.abortController = controller;
    this.updateState({
      mode: "device",
      deviceData: null,
      error: null,
    });
    try {
      const deviceData = await requestDeviceCode({
        endpoint: this.props.endpoint,
        clientId,
        signal: controller.signal,
      });
      if (controller.signal.aborted) {
        return;
      }
      this.updateState({
        deviceData,
      });
      const token = await pollForAccessToken({
        endpoint: this.props.endpoint,
        clientId,
        deviceCode: deviceData.device_code,
        interval: deviceData.interval,
        expiresIn: deviceData.expires_in,
        signal: controller.signal,
      });
      if (controller.signal.aborted) {
        return;
      }
      await this.props.onLogin(token);
    } catch (e) {
      if (controller.signal.aborted) {
        return;
      }
      const message = e instanceof DeviceFlowError ? e.message : `Sign-in failed: ${e.message}`;
      this.updateState({
        error: message,
      });
    }
  }
  cancelDeviceFlow() {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    this.updateState({
      mode: "start",
      deviceData: null,
      error: null,
    });
  }
  showTokenInput() {
    this.updateState({
      mode: "token",
      error: null,
    });
  }
  backToStart() {
    this.updateState({
      mode: "start",
      error: null,
    });
  }
  handleSubmitToken(e) {
    if (e) {
      e.preventDefault();
    }
    this.props.onLogin(this.state.token);
  }
  handleSubmitTokenClick(e) {
    e.preventDefault();
    this.handleSubmitToken();
  }
  handleTokenChange(e) {
    this.updateState({
      token: e.target.value,
    });
  }
}

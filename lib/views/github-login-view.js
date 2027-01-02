import View, { h, iconClasses } from "../etch/view.js";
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
    return h("div", { className: "github-panel-GithubLoginView" }, subview);
  }
  renderStart() {
    return h(
      "div",
      { className: "github-panel-GithubLoginView-Subview" },
      h("div", { className: `github-panel-LargeIcon ${iconClasses("mark-github")}` }),
      h("h1", null, "Log in to GitHub"),
      (Array.isArray(this.props.children) ? this.props.children.length > 0 : this.props.children)
        ? this.props.children
        : h(
            "div",
            { className: "initialize-repo-description" },
            h("span", null, "Log in to GitHub to access PR information and more!"),
          ),
      h(
        "button",
        { onClick: this.startDeviceFlow, className: `btn btn-primary ${iconClasses("octoface")}` },
        "Sign in with GitHub",
      ),
      h(
        "p",
        null,
        h(
          "a",
          { className: "github-panel-GithubLoginView-tokenLink", onClick: this.showTokenInput },
          "Sign in with a personal access token instead",
        ),
      ),
    );
  }
  renderDeviceFlow() {
    const { deviceData, error } = this.state;
    let body;
    if (error) {
      body = h("div", { className: "error-messages" }, h("span", null, error));
    } else if (deviceData) {
      body = h(
        "div",
        { className: "github-panel-GithubLoginView-device" },
        h(
          "p",
          null,
          "Enter this code at",
          " ",
          h("a", { href: deviceData.verification_uri }, deviceData.verification_uri),
          ":",
        ),
        h(
          "div",
          { className: "github-panel-GithubLoginView-userCode" },
          h("code", null, deviceData.user_code),
          h(
            "button",
            {
              className: `btn ${iconClasses("clippy")}`,
              onClick: () => lumine.clipboard.write(deviceData.user_code),
            },
            "Copy",
          ),
        ),
        h(
          "p",
          null,
          h("span", { className: "github-panel-Spinner loading-indicator" }),
          " Waiting for you to authorize in the browser…",
        ),
      );
    } else {
      body = h(
        "p",
        null,
        h("span", { className: "github-panel-Spinner loading-indicator" }),
        " Requesting a code…",
      );
    }
    return h(
      "div",
      { className: "github-panel-GithubLoginView-Subview" },
      h("div", { className: `github-panel-LargeIcon ${iconClasses("mark-github")}` }),
      h("h1", null, "Sign in with GitHub"),
      body,
      h(
        "button",
        { onClick: this.cancelDeviceFlow, className: `btn ${iconClasses("remove-close")}` },
        error ? "Back" : "Cancel",
      ),
    );
  }
  renderTokenHint() {
    if (this.props.tokenStatus === INSUFFICIENT) {
      return h(
        "span",
        null,
        "Hint: Entered token has insufficient scopes. Update the scopes on your token and try again. See Dev Tools console for details.",
      );
    }
  }
  renderTokenInput() {
    return h(
      "form",
      { className: "github-panel-GithubLoginView-Subview", onSubmit: this.handleSubmitToken },
      h("div", { className: `github-panel-LargeIcon ${iconClasses("mark-github")}` }),
      h("h1", null, "Enter Token"),
      h(
        "ol",
        null,
        h(
          "li",
          null,
          "Visit",
          " ",
          h(
            "a",
            {
              href: "https://github.com/settings/tokens/new?scopes=repo,workflow,user:email,read:org&description=Lumine%20github-panel",
            },
            "github.com/settings/tokens",
          ),
          " ",
          "to generate a new Personal Access Token (classic).",
        ),
        h(
          "li",
          null,
          "Ensure it has the following permissions: ",
          h("code", null, "repo"),
          ", ",
          h("code", null, "workflow"),
          ",",
          " ",
          h("code", null, "read:org"),
          ", and ",
          h("code", null, "user:email"),
          ".",
        ),
        h("li", null, "Enter the token below:"),
      ),
      this.renderTokenHint(),
      h("input", {
        type: "text",
        className: "input-text native-key-bindings",
        placeholder: "Enter your token...",
        value: this.state.token,
        onChange: this.handleTokenChange,
      }),
      h(
        "ul",
        null,
        h(
          "li",
          null,
          h(
            "button",
            {
              type: "button",
              onClick: this.backToStart,
              className: `btn ${iconClasses("remove-close")}`,
            },
            "Back",
          ),
        ),
        h(
          "li",
          null,
          h(
            "button",
            {
              type: "submit",
              onClick: this.handleSubmitTokenClick,
              className: `btn btn-primary ${iconClasses("check")}`,
            },
            "Login",
          ),
        ),
      ),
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

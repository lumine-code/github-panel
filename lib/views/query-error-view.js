import View, { h } from "../etch/view.js";
import GithubLoginView from "./github-login-view.js";
import ErrorView from "./error-view.js";
import OfflineView from "./offline-view.js";
export default class QueryErrorView extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    const e = this.props.error;
    if (e.response) {
      switch (e.response.status) {
        case 401:
          return h("span", { style: { display: "contents" } }, this.render401());
        case 200:
          // Do the default
          break;
        default:
          return h(
            "span",
            { style: { display: "contents" } },
            this.renderUnknown(e.response, e.responseText),
          );
      }
    }
    if (e.errors) {
      return h("span", { style: { display: "contents" } }, this.renderGraphQLErrors(e.errors));
    }
    if (e.network) {
      return h("span", { style: { display: "contents" } }, this.renderNetworkError());
    }
    return h(ErrorView, {
      title: e.message,
      descriptions: [e.stack],
      preformatted: true,
      ...this.errorViewProps(),
      environment: this.props.environment,
    });
  }
  renderGraphQLErrors(errors) {
    return h(ErrorView, {
      title: "Query errors reported",
      descriptions: errors.map((e) => e.message),
      ...this.errorViewProps(),
      environment: this.props.environment,
    });
  }
  renderNetworkError() {
    return h(OfflineView, { retry: this.props.retry, environment: this.props.environment });
  }
  render401() {
    return h(
      "div",
      { className: "github-panel-GithubLoginView-Container" },
      h(
        GithubLoginView,
        { onLogin: this.props.login, environment: this.props.environment },
        h(
          "p",
          null,
          "The API endpoint returned a unauthorized error. Please try to re-authenticate with the endpoint.",
        ),
      ),
    );
  }
  renderUnknown(response, text) {
    return h(ErrorView, {
      title: `Received an error response: ${response.status}`,
      descriptions: [text],
      preformatted: true,
      ...this.errorViewProps(),
      environment: this.props.environment,
    });
  }
  errorViewProps() {
    return {
      retry: this.props.retry,
      logout: this.props.logout,
    };
  }
}

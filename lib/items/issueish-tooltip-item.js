import { h, mount } from "../etch/view.js";
import GraphQLQuery from "../graphql/query.js";
import * as queries from "../graphql/queries.js";
import IssueishTooltipContainer from "../containers/issueish-tooltip-container.js";
export default class IssueishTooltipItem {
  constructor(issueishUrl, relayEnvironment) {
    this.issueishUrl = issueishUrl;
    this.relayEnvironment = relayEnvironment;
  }
  getElement() {
    return this.element;
  }
  get element() {
    if (!this._element) {
      this._element = document.createElement("div");
      const rootContainer = h(GraphQLQuery, {
        environment: this.relayEnvironment,
        query: queries.issueishTooltipItemQuery,
        variables: { issueishUrl: this.issueishUrl },
        render: ({ error, props, retry }) => {
          if (error) {
            return h("div", null, "Could not load information");
          } else if (props) {
            return h(IssueishTooltipContainer, { ...props, environment: this.relayEnvironment });
          } else {
            return h(
              "div",
              { className: "github-panel-Loader loading-indicator" },
              h("span", { className: "github-panel-Spinner" }),
            );
          }
        },
      });
      this._root = mount(rootContainer, this._element);
    }
    return this._element;
  }
  destroy() {
    if (this._root) {
      const root = this._root;
      this._root = null;
      delete this._element;
      root.destroy();
    }
  }
}

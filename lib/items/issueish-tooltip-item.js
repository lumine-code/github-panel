/** @babel */
/** @jsx h */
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
      const rootContainer = (
        <GraphQLQuery
          environment={this.relayEnvironment}
          query={queries.issueishTooltipItemQuery}
          variables={{
            issueishUrl: this.issueishUrl,
          }}
          render={({ error, props, retry }) => {
            if (error) {
              return <div>Could not load information</div>;
            } else if (props) {
              return <IssueishTooltipContainer {...props} environment={this.relayEnvironment} />;
            } else {
              return (
                <div className="github-panel-Loader loading-indicator">
                  <span className="github-panel-Spinner" />
                </div>
              );
            }
          }}
        />
      );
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

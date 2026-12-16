/** @babel */
/** @jsx h */
import { h, mount } from "../etch/view.js";
import GraphQLQuery from "../graphql/query.js";
import * as queries from "../graphql/queries.js";
import UserMentionTooltipContainer from "../containers/user-mention-tooltip-container.js";
export default class UserMentionTooltipItem {
  constructor(username, relayEnvironment) {
    this.username = username.substr(1);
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
          query={queries.userMentionTooltipItemQuery}
          variables={{
            username: this.username,
          }}
          render={({ error, props, retry }) => {
            if (error) {
              return <div>Could not load information</div>;
            } else if (props) {
              return <UserMentionTooltipContainer {...props} environment={this.relayEnvironment} />;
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

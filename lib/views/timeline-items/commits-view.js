import View, { h } from "../../etch/view.js";
import Octicon from "../../lumine/octicon.js";
import CommitView from "./commit-view.js";
export class BareCommitsView extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    return h(
      "div",
      { className: "timeline-item commits" },
      this.renderSummary(),
      this.renderCommits(),
    );
  }
  renderSummary() {
    if (this.props.nodes.length > 1) {
      const namesString = this.calculateNames(this.getCommits());
      return h(
        "div",
        { className: "info-row" },
        h(Octicon, {
          className: "pre-timeline-item-icon",
          icon: "repo-push",
          environment: this.props.environment,
        }),
        h("span", { className: "comment-message-header" }, namesString, " added some commits..."),
      );
    } else {
      return null;
    }
  }
  renderCommits() {
    return this.getCommits().map((commit) => {
      return h(CommitView, {
        key: commit.id,
        commit,
        onBranch: this.props.onBranch,
        openCommit: this.props.openCommit,
        environment: this.props.environment,
      });
    });
  }
  getCommits() {
    return this.props.nodes.map((n) => n.commit);
  }
  calculateNames(commits) {
    let names = new Set();
    commits.forEach((commit) => {
      let name = null;
      if (commit.author.user) {
        name = commit.author.user.login;
      } else if (commit.author.name) {
        name = commit.author.name;
      }
      if (name && !names.has(name)) {
        names.add(name);
      }
    });
    names = Array.from(names);
    if (names.length === 1) {
      return names[0];
    } else if (names.length === 2) {
      return `${names[0]} and ${names[1]}`;
    } else if (names.length > 2) {
      return `${names[0]}, ${names[1]}, and others`;
    } else {
      return "Someone";
    }
  }
}
export default BareCommitsView;

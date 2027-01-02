import View, { h, iconClasses } from "../etch/view.js";
import createRefetchView from "../graphql/refetch.js";
import * as queries from "../graphql/queries.js";
import cx from "classnames";
import IssueTimelineController from "../controllers/issue-timeline-controller.js";
import EmojiReactionsController from "../controllers/emoji-reactions-controller.js";
import Octicon from "../lumine/octicon.js";
import IssueishBadge from "../views/issueish-badge.js";
import GithubDotcomMarkdown from "../views/github-dotcom-markdown.js";
import PeriodicRefresher from "../periodic-refresher.js";
import { GHOST_USER } from "../helpers.js";
export class BareIssueDetailView extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  state = {
    refreshing: false,
  };
  didMount() {
    this.refresher = new PeriodicRefresher(BareIssueDetailView, {
      interval: () => 5 * 60 * 1000,
      getCurrentId: () => this.props.issue.id,
      refresh: this.refresh,
      minimumIntervalPerId: 2 * 60 * 1000,
    });
    // auto-refresh disabled for now until pagination is handled
    // this.refresher.start();
  }
  willDestroy() {
    this.refresher.destroy();
  }
  renderIssueBody(issue) {
    return h(
      "div",
      {
        className: "github-panel-IssueishDetailView-issueBody",
        attributes: { "data-scroll-wheel": "" },
      },
      h(GithubDotcomMarkdown, {
        html: issue.bodyHTML || "<em>No description provided.</em>",
        switchToIssueish: this.props.switchToIssueish,
        environment: this.props.environment,
      }),
      h(EmojiReactionsController, {
        reactable: issue,
        tooltips: this.props.tooltips,
        reportRelayError: this.props.reportRelayError,
        environment: this.props.environment,
      }),
      h(IssueTimelineController, {
        issue,
        switchToIssueish: this.props.switchToIssueish,
        environment: this.props.environment,
      }),
    );
  }
  render() {
    const repo = this.props.repository;
    const issue = this.props.issue;
    const author = issue.author || GHOST_USER;
    return h(
      "div",
      { className: "github-panel-IssueishDetailView native-key-bindings" },
      h(
        "div",
        { className: "github-panel-IssueishDetailView-container" },
        h(
          "header",
          { className: "github-panel-IssueishDetailView-header" },
          h(
            "div",
            { className: "github-panel-IssueishDetailView-headerColumn" },
            h(
              "a",
              { className: "github-panel-IssueishDetailView-avatar", href: author.url },
              h("img", {
                className: "github-panel-IssueishDetailView-avatarImage",
                src: author.avatarUrl || null,
                title: author.login,
                alt: author.login,
              }),
            ),
          ),
          h(
            "div",
            { className: "github-panel-IssueishDetailView-headerColumn is-flexible" },
            h(
              "div",
              { className: "github-panel-IssueishDetailView-headerRow is-fullwidth" },
              h(
                "a",
                { className: "github-panel-IssueishDetailView-title", href: issue.url },
                issue.title,
              ),
            ),
            h(
              "div",
              { className: "github-panel-IssueishDetailView-headerRow" },
              h(IssueishBadge, {
                className: "github-panel-IssueishDetailView-headerBadge",
                type: issue.__typename,
                state: issue.state,
                environment: this.props.environment,
              }),
              h(Octicon, {
                icon: "repo-sync",
                className: cx("github-panel-IssueishDetailView-headerRefreshButton", {
                  refreshing: this.state.refreshing,
                }),
                onClick: this.handleRefreshClick,
                environment: this.props.environment,
              }),
              h(
                "a",
                {
                  className: "github-panel-IssueishDetailView-headerLink",
                  title: "open on GitHub.com",
                  href: issue.url,
                  onClick: this.recordOpenInBrowserEvent,
                },
                repo.owner.login,
                "/",
                repo.name,
                "#",
                issue.number,
              ),
            ),
          ),
        ),
        this.renderIssueBody(issue),
        h(
          "footer",
          { className: "github-panel-IssueishDetailView-footer" },
          h(
            "a",
            {
              className: `github-panel-IssueishDetailView-footerLink ${iconClasses("mark-github")}`,
              href: issue.url,
            },
            repo.owner.login,
            "/",
            repo.name,
            "#",
            issue.number,
          ),
        ),
      ),
    );
  }
  handleRefreshClick = (e) => {
    e.preventDefault();
    this.refresher.refreshNow(true);
  };
  recordOpenInBrowserEvent = () => {};
  refresh = () => {
    if (this.state.refreshing) {
      return;
    }
    this.updateState({
      refreshing: true,
    });
    this.props.relay.refetch(
      {
        repoId: this.props.repository.id,
        issueishId: this.props.issue.id,
        timelineCount: 100,
        timelineCursor: null,
      },
      null,
      (err) => {
        if (err) {
          this.props.reportRelayError("Unable to refresh issue details", err);
        }
        this.updateState({
          refreshing: false,
        });
      },
      {
        force: true,
      },
    );
  };
}
export default createRefetchView(
  BareIssueDetailView,
  {
    repository: null,
    issue: null,
  },
  queries.issueDetailViewRefetchQuery,
);

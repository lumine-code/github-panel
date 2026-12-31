import View, { h } from "../etch/view.js";
import createRefetchView from "../graphql/refetch.js";
import * as queries from "../graphql/queries.js";
import cx from "classnames";
import PeriodicRefresher from "../periodic-refresher.js";
import Octicon from "../lumine/octicon.js";
import PullRequestChangedFilesContainer from "../containers/pr-changed-files-container.js";
import { checkoutStates } from "../controllers/pr-checkout-controller.js";
import PullRequestTimelineController from "../controllers/pr-timeline-controller.js";
import EmojiReactionsController from "../controllers/emoji-reactions-controller.js";
import GithubDotcomMarkdown from "../views/github-dotcom-markdown.js";
import IssueishBadge from "../views/issueish-badge.js";
import CheckoutButton from "./checkout-button.js";
import PullRequestCommitsView from "../views/pr-commits-view.js";
import PullRequestStatusesView from "../views/pr-statuses-view.js";
import ReviewsFooterView from "../views/reviews-footer-view.js";
import { PAGE_SIZE, GHOST_USER } from "../helpers.js";
export class BarePullRequestDetailView extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  state = {
    refreshing: false,
  };
  didMount() {
    this.refresher = new PeriodicRefresher(BarePullRequestDetailView, {
      interval: () => 5 * 60 * 1000,
      getCurrentId: () => this.props.pullRequest.id,
      refresh: this.refresh,
      minimumIntervalPerId: 2 * 60 * 1000,
    });
    // auto-refresh disabled for now until pagination is handled
    // this.refresher.start();
  }
  willDestroy() {
    this.refresher.destroy();
  }
  renderPrMetadata(pullRequest, repo) {
    const author = this.getAuthor(pullRequest);
    return h(
      "span",
      { className: "github-panel-IssueishDetailView-meta" },
      h(
        "code",
        { className: "github-panel-IssueishDetailView-baseRefName" },
        pullRequest.isCrossRepository
          ? `${repo.owner.login}/${pullRequest.baseRefName}`
          : pullRequest.baseRefName,
      ),
      " ‹ ",
      h(
        "code",
        { className: "github-panel-IssueishDetailView-headRefName" },
        pullRequest.isCrossRepository
          ? `${author.login}/${pullRequest.headRefName}`
          : pullRequest.headRefName,
      ),
    );
  }
  renderPullRequestBody(pullRequest) {
    const onBranch = this.props.checkoutOp.why() === checkoutStates.CURRENT;
    return h(
      "div",
      { className: "github-panel-tabs" },
      h(
        "div",
        {
          className: "github-panel-tablist",
          attributes: { role: "tablist", "aria-label": "Pull request sections" },
          onKeyDown: this.handleTabKeyDown,
        },
        h(
          "button",
          {
            className: "github-panel-tab",
            type: "button",
            tabIndex: this.props.selectedTab === 0 ? 0 : -1,
            onClick: () => this.onTabSelected(0),
            attributes: {
              role: "tab",
              "aria-selected": this.props.selectedTab === 0,
              "data-tab-index": 0,
            },
          },
          h(Octicon, {
            icon: "info",
            className: "github-panel-tab-icon",
            environment: this.props.environment,
          }),
          "Overview",
        ),
        h(
          "button",
          {
            className: "github-panel-tab",
            type: "button",
            tabIndex: this.props.selectedTab === 1 ? 0 : -1,
            onClick: () => this.onTabSelected(1),
            attributes: {
              role: "tab",
              "aria-selected": this.props.selectedTab === 1,
              "data-tab-index": 1,
            },
          },
          h(Octicon, {
            icon: "checklist",
            className: "github-panel-tab-icon",
            environment: this.props.environment,
          }),
          "Build Status",
        ),
        h(
          "button",
          {
            className: "github-panel-tab",
            type: "button",
            tabIndex: this.props.selectedTab === 2 ? 0 : -1,
            onClick: () => this.onTabSelected(2),
            attributes: {
              role: "tab",
              "aria-selected": this.props.selectedTab === 2,
              "data-tab-index": 2,
            },
          },
          h(Octicon, {
            icon: "git-commit",
            className: "github-panel-tab-icon",
            environment: this.props.environment,
          }),
          "Commits",
          h("span", { className: "github-panel-tab-count" }, pullRequest.countedCommits.totalCount),
        ),
        h(
          "button",
          {
            className: "github-panel-tab",
            type: "button",
            tabIndex: this.props.selectedTab === 3 ? 0 : -1,
            onClick: () => this.onTabSelected(3),
            attributes: {
              role: "tab",
              "aria-selected": this.props.selectedTab === 3,
              "data-tab-index": 3,
            },
          },
          h(Octicon, {
            icon: "diff",
            className: "github-panel-tab-icon",
            environment: this.props.environment,
          }),
          "Files",
          h("span", { className: "github-panel-tab-count" }, pullRequest.changedFiles),
        ),
      ),
      // 'Reviews' tab to be added in the future.
      // overview
      h(
        "div",
        {
          hidden: this.props.selectedTab !== 0,
          attributes: { role: "tabpanel", "data-scroll-wheel": "" },
          className: "github-panel-tab-panel",
        },
        this.props.selectedTab === 0 &&
          h(
            "div",
            null,
            h(
              "div",
              { className: "github-panel-IssueishDetailView-overview" },
              h(GithubDotcomMarkdown, {
                html: pullRequest.bodyHTML || "<em>No description provided.</em>",
                switchToIssueish: this.props.switchToIssueish,
                environment: this.props.environment,
              }),
              h(EmojiReactionsController, {
                reactable: pullRequest,
                tooltips: this.props.tooltips,
                reportRelayError: this.props.reportRelayError,
                environment: this.props.environment,
              }),
              h(PullRequestTimelineController, {
                onBranch,
                openCommit: this.props.openCommit,
                pullRequest,
                switchToIssueish: this.props.switchToIssueish,
                environment: this.props.environment,
              }),
            ),
          ),
      ),
      // build status
      h(
        "div",
        {
          hidden: this.props.selectedTab !== 1,
          attributes: { role: "tabpanel", "data-scroll-wheel": "" },
          className: "github-panel-tab-panel",
        },
        this.props.selectedTab === 1 &&
          h(
            "div",
            null,
            h(
              "div",
              { className: "github-panel-IssueishDetailView-buildStatus" },
              h(PullRequestStatusesView, {
                pullRequest,
                displayType: "full",
                switchToIssueish: this.props.switchToIssueish,
                environment: this.props.environment,
              }),
            ),
          ),
      ),
      // commits
      h(
        "div",
        {
          hidden: this.props.selectedTab !== 2,
          attributes: { role: "tabpanel", "data-scroll-wheel": "" },
          className: "github-panel-tab-panel",
        },
        this.props.selectedTab === 2 &&
          h(
            "div",
            null,
            h(PullRequestCommitsView, {
              pullRequest,
              onBranch,
              openCommit: this.props.openCommit,
              environment: this.props.environment,
            }),
          ),
      ),
      // files changed
      h(
        "div",
        {
          className: "github-panel-tab-panel github-panel-IssueishDetailView-filesChanged",
          hidden: this.props.selectedTab !== 3,
          attributes: { role: "tabpanel", "data-scroll-wheel": "" },
        },
        this.props.selectedTab === 3 &&
          h(
            "div",
            { className: "github-panel-IssueishDetailView-diff" },
            h(PullRequestChangedFilesContainer, {
              localRepository: this.props.localRepository,
              owner: this.props.repository.owner.login,
              repo: this.props.repository.name,
              number: pullRequest.number,
              endpoint: this.props.endpoint,
              token: this.props.token,
              reviewCommentsLoading: this.props.reviewCommentsLoading,
              reviewCommentThreads: this.props.reviewCommentThreads,
              workspace: this.props.workspace,
              commands: this.props.commands,
              keymaps: this.props.keymaps,
              tooltips: this.props.tooltips,
              config: this.props.config,
              workdirPath: this.props.workdirPath,
              itemType: this.props.itemType,
              refEditor: this.props.refEditor,
              refPatchView: this.props.refPatchView,
              presentationState: this.props.presentationState,
              copySnapshot: this.props.copySnapshot,
              destroy: this.props.destroy,
              shouldRefetch: this.state.refreshing,
              switchToIssueish: this.props.switchToIssueish,
              pullRequest: this.props.pullRequest,
              initChangedFilePath: this.props.initChangedFilePath,
              initChangedFilePosition: this.props.initChangedFilePosition,
              onOpenFilesTab: this.props.onOpenFilesTab,
              environment: this.props.environment,
            }),
          ),
      ),
    );
  }
  render() {
    const repo = this.props.repository;
    const pullRequest = this.props.pullRequest;
    const author = this.getAuthor(pullRequest);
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
                { className: "github-panel-IssueishDetailView-title", href: pullRequest.url },
                pullRequest.title,
              ),
            ),
            h(
              "div",
              { className: "github-panel-IssueishDetailView-headerRow" },
              h(IssueishBadge, {
                className: "github-panel-IssueishDetailView-headerBadge",
                type: pullRequest.__typename,
                state: pullRequest.state,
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
                  href: pullRequest.url,
                  onClick: this.recordOpenInBrowserEvent,
                },
                repo.owner.login,
                "/",
                repo.name,
                "#",
                pullRequest.number,
              ),
              h(
                "span",
                { className: "github-panel-IssueishDetailView-headerStatus" },
                h(PullRequestStatusesView, {
                  pullRequest,
                  displayType: "check",
                  switchToIssueish: this.props.switchToIssueish,
                  environment: this.props.environment,
                }),
              ),
            ),
            h(
              "div",
              { className: "github-panel-IssueishDetailView-headerRow" },
              this.renderPrMetadata(pullRequest, repo),
            ),
          ),
          h(
            "div",
            { className: "github-panel-IssueishDetailView-headerColumn" },
            h(CheckoutButton, {
              checkoutOp: this.props.checkoutOp,
              classNamePrefix: "github-panel-IssueishDetailView-checkoutButton--",
              classNames: ["github-panel-IssueishDetailView-checkoutButton"],
              environment: this.props.environment,
            }),
          ),
        ),
        this.renderPullRequestBody(pullRequest),
        h(ReviewsFooterView, {
          commentsResolved: this.props.reviewCommentsResolvedCount,
          totalComments: this.props.reviewCommentsTotalCount,
          openReviews: this.props.openReviews,
          pullRequestURL: `${this.props.pullRequest.url}/files`,
          environment: this.props.environment,
        }),
      ),
    );
  }
  handleRefreshClick = (e) => {
    e.preventDefault();
    this.refresher.refreshNow(true);
  };
  recordOpenInBrowserEvent = () => {};
  onTabSelected = (index) => {
    this.props.onTabSelected(index);
  };
  handleTabKeyDown = (event) => {
    const index = this.props.selectedTab;
    const next = { ArrowRight: (index + 1) % 4, ArrowLeft: (index + 3) % 4, Home: 0, End: 3 }[
      event.key
    ];
    if (next === undefined) return;
    event.preventDefault();
    this.onTabSelected(next);
    event.currentTarget.querySelector(`[data-tab-index="${next}"]`)?.focus();
  };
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
        issueishId: this.props.pullRequest.id,
        timelineCount: PAGE_SIZE,
        timelineCursor: null,
        commitCount: PAGE_SIZE,
        commitCursor: null,
      },
      null,
      (err) => {
        if (err) {
          this.props.reportRelayError("Unable to refresh pull request details", err);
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
  getAuthor(pullRequest) {
    return pullRequest.author || GHOST_USER;
  }
}
export default createRefetchView(
  BarePullRequestDetailView,
  {
    repository: null,
    pullRequest: null,
  },
  queries.prDetailViewRefetchQuery,
);

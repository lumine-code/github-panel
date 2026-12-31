import View, { h } from "../etch/view.js";
import LoadingView from "./loading-view.js";
import QueryErrorView from "../views/query-error-view.js";
import GithubLoginView from "../views/github-login-view.js";
import RemoteSelectorView from "./remote-selector-view.js";
import GithubTabHeaderContainer from "../containers/github-tab-header-container.js";
import GitHubBlankNoLocal from "./github-blank-nolocal.js";
import GitHubBlankUninitialized from "./github-blank-uninitialized.js";
import GitHubBlankNoRemote from "./github-blank-noremote.js";
import RemoteContainer from "../containers/remote-container.js";
import { UNAUTHENTICATED, INSUFFICIENT } from "../shared/token-status.js";
export default class GitHubTabView extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    return h(
      "div",
      { className: "github-panel-GitHub", tabIndex: "-1", ref: this.props.rootHolder.setter },
      this.renderHeader(),
      h("div", { className: "github-panel-GitHub-content" }, this.renderRemote()),
    );
  }
  renderRemote() {
    if (this.props.token === null) {
      return h(LoadingView, { environment: this.props.environment });
    }
    if (this.props.token === UNAUTHENTICATED) {
      return h(GithubLoginView, {
        onLogin: this.props.handleLogin,
        environment: this.props.environment,
      });
    }
    if (this.props.token === INSUFFICIENT) {
      return h(
        GithubLoginView,
        {
          onLogin: this.props.handleLogin,
          tokenStatus: INSUFFICIENT,
          environment: this.props.environment,
        },
        h(
          "p",
          null,
          "Your token no longer has sufficient authorizations. Please re-authenticate and generate a new one.",
        ),
      );
    }
    if (this.props.token instanceof Error) {
      return h(QueryErrorView, {
        error: this.props.token,
        retry: this.props.handleTokenRetry,
        login: this.props.handleLogin,
        logout: this.props.handleLogout,
        environment: this.props.environment,
      });
    }
    if (this.props.isLoading) {
      return h(LoadingView, { environment: this.props.environment });
    }
    if (this.props.repository.isAbsent() || this.props.repository.isAbsentGuess()) {
      return h(GitHubBlankNoLocal, {
        openCreateDialog: this.props.openCreateDialog,
        openCloneDialog: this.props.openCloneDialog,
        repositorySetupAvailable: this.props.repositorySetupAvailable,
        environment: this.props.environment,
      });
    }
    if (this.props.repository.isEmpty()) {
      return h(GitHubBlankUninitialized, {
        openBoundPublishDialog: this.props.openBoundPublishDialog,
        openInitializeDialog: this.props.openInitializeDialog,
        repositorySetupAvailable: this.props.repositorySetupAvailable,
        environment: this.props.environment,
      });
    }
    if (this.props.currentRemote.isPresent()) {
      // Single, chosen or unambiguous remote
      return h(
        RemoteContainer, // Connection
        {
          endpoint: this.props.currentRemote.getEndpoint(),
          token: this.props.token, // Repository attributes
          refresher: this.props.refresher,
          pushInProgress: this.props.pushInProgress,
          workingDirectory: this.props.workingDirectory,
          workspace: this.props.workspace,
          remote: this.props.currentRemote,
          remotes: this.props.remotes,
          branches: this.props.branches,
          aheadCount: this.props.aheadCount, // Action methods
          handleLogin: this.props.handleLogin,
          handleLogout: this.props.handleLogout,
          onPushBranch: () =>
            this.props.handlePushBranch(this.props.currentBranch, this.props.currentRemote),
          environment: this.props.environment,
        },
      );
    }
    if (this.props.manyRemotesAvailable) {
      // No chosen remote, multiple remotes hosted on GitHub instances
      return h(RemoteSelectorView, {
        remotes: this.props.remotes,
        currentBranch: this.props.currentBranch,
        selectRemote: this.props.handleRemoteSelect,
        environment: this.props.environment,
      });
    }
    return h(GitHubBlankNoRemote, {
      openBoundPublishDialog: this.props.openBoundPublishDialog,
      environment: this.props.environment,
    });
  }
  renderHeader() {
    return h(
      GithubTabHeaderContainer, // Connection
      {
        endpoint: this.props.endpoint,
        token: this.props.token, // Workspace
        currentWorkDir: this.props.currentWorkDir || this.props.workingDirectory,
        contextLocked: this.props.contextLocked,
        changeWorkingDirectory: this.props.changeWorkingDirectory,
        setContextLock: this.props.setContextLock,
        getCurrentWorkDirs: this.props.getCurrentWorkDirs, // Event Handlers
        onDidChangeWorkDirs: this.props.onDidChangeWorkDirs,
        environment: this.props.environment,
      },
    );
  }
}

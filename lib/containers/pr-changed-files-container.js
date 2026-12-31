import View, { h } from "../etch/view.js";
import { CompositeDisposable } from "lumine";
import PullRequestPatchContainer from "./pr-patch-container.js";
import { getDiffService } from "../diff-service.js";
import LoadingView from "../views/loading-view.js";
import ErrorView from "../views/error-view.js";
export default class PullRequestChangedFilesContainer extends View {
  state = { diffView: "unified" };

  constructor(props, children) {
    super(props, children);
    this.lastPatch = {
      patch: null,
      subs: new CompositeDisposable(),
    };
    this.initialize();
  }
  willDestroy() {
    this.lastPatch.subs.dispose();
  }
  render() {
    const patchProps = {
      owner: this.props.owner,
      repo: this.props.repo,
      number: this.props.number,
      endpoint: this.props.endpoint,
      token: this.props.token,
      refetch: this.props.shouldRefetch,
      copySnapshot: this.props.copySnapshot,
    };
    return h(PullRequestPatchContainer, {
      ...patchProps,
      children: this.renderPatchResult,
      environment: this.props.environment,
    });
  }
  renderPatchResult = (error, multiFilePatch) => {
    if (multiFilePatch === null || error !== null || !getDiffService()) {
      this.lastPatch.subs.dispose();
      this.lastPatch = { patch: null, subs: new CompositeDisposable() };
    }
    if (!getDiffService())
      return h(ErrorView, { descriptions: ["Enable Git Panel to display the diff."] });
    if (error === null && multiFilePatch === null) {
      return h(LoadingView, { environment: this.props.environment });
    }
    if (error !== null) {
      return h(ErrorView, { descriptions: [error], environment: this.props.environment });
    }
    if (multiFilePatch !== this.lastPatch.patch) {
      this.lastPatch.subs.dispose();
      this.lastPatch = {
        subs: new CompositeDisposable(
          ...multiFilePatch
            .getFilePatches()
            .map((fp) => fp.onDidChangeRenderStatus(() => this.invalidate())),
        ),
        patch: multiFilePatch,
      };
    }
    const ChangesView = getDiffService()?.ChangesView;
    if (!ChangesView)
      return h(ErrorView, { descriptions: ["The git-panel.diff service is inactive."] });
    return h(ChangesView, {
      ref: this.props.refPatchView?.setter,
      ...this.props,
      title: "Changed Files",
      readOnly: true,
      initialDiffView: this.state.diffView,
      presentationState: this.props.presentationState,
      onDiffViewChange: this.didChangeDiffView,
      multiFilePatch,
      repository: this.props.localRepository,
      reviewCommentsLoading: this.props.reviewCommentsLoading,
      reviewCommentThreads: this.props.reviewCommentThreads,
      surface: () => {},
      environment: this.props.environment,
    });
  };

  didChangeDiffView = (diffView) => this.updateState({ diffView });
}

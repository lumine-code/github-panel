import View, { h } from "../etch/view.js";
import { resolveQuery } from "../helpers.js";
import GraphQLQuery from "../graphql/query.js";
import * as queries from "../graphql/queries.js";
import { PAGE_SIZE } from "../helpers.js";
import { UNAUTHENTICATED, INSUFFICIENT } from "../shared/token-status.js";
import PullRequestPatchContainer from "./pr-patch-container.js";
import ObserveModel from "../views/observe-model.js";
import LoadingView from "../views/loading-view.js";
import GithubLoginView from "../views/github-login-view.js";
import ErrorView from "../views/error-view.js";
import QueryErrorView from "../views/query-error-view.js";
import { createEnvironment } from "../graphql/environment.js";
import ReviewsController from "../controllers/reviews-controller.js";
import AggregatedReviewsContainer from "./aggregated-reviews-container.js";
import CommentPositioningContainer from "./comment-positioning-container.js";
export default class ReviewsContainer extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    return h(ObserveModel, {
      model: this.props.loginModel,
      fetchData: this.fetchToken,
      children: this.renderWithToken,
      environment: this.props.environment,
    });
  }
  renderWithToken = (token) => {
    if (this.presentedToken !== token) this.presentedToken = null;
    if (!token) {
      return h(LoadingView, { icon: "comment-discussion", message: "Loading reviews…" });
    }
    if (token instanceof Error) {
      return h(QueryErrorView, {
        error: token,
        retry: this.handleTokenRetry,
        login: this.handleLogin,
        logout: this.handleLogout,
        environment: this.props.environment,
      });
    }
    if (token === UNAUTHENTICATED) {
      return h(GithubLoginView, {
        endpoint: this.props.endpoint,
        onLogin: this.handleLogin,
        environment: this.props.environment,
      });
    }
    if (token === INSUFFICIENT) {
      return h(
        GithubLoginView,
        {
          endpoint: this.props.endpoint,
          onLogin: this.handleLogin,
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
    return h(PullRequestPatchContainer, {
      owner: this.props.owner,
      repo: this.props.repo,
      number: this.props.number,
      endpoint: this.props.endpoint,
      token,
      largeDiffThreshold: Infinity,
      children: (error, patch, patchPending) =>
        this.renderWithPatch(error, { token, patch, patchPending }),
      environment: this.props.environment,
    });
  };
  renderWithPatch(patchError, { token, patch, patchPending }) {
    return h(ObserveModel, {
      model: this.props.repository,
      fetchData: this.fetchRepositoryData,
      children: (repoData) =>
        this.renderWithRepositoryData(repoData, { token, patch, patchPending, patchError }),
      environment: this.props.environment,
    });
  }
  renderWithRepositoryData(repoData, { token, patch, patchPending, patchError }) {
    const environment = createEnvironment(this.props.endpoint, token);
    const query = queries.reviewsContainerQuery;
    const variables = {
      repoOwner: this.props.owner,
      repoName: this.props.repo,
      prNumber: this.props.number,
      reviewCount: PAGE_SIZE,
      reviewCursor: null,
      threadCount: PAGE_SIZE,
      threadCursor: null,
      commentCount: PAGE_SIZE,
      commentCursor: null,
    };
    return h(GraphQLQuery, {
      environment,
      query,
      variables,
      render: (queryResult) =>
        this.renderWithQuery(queryResult, { repoData, patch, patchPending, patchError, token }),
    });
  }
  renderWithQuery({ error, props, retry }, { repoData, patch, patchPending, patchError, token }) {
    if (error) {
      return h(QueryErrorView, {
        error,
        login: this.handleLogin,
        retry,
        logout: this.handleLogout,
        environment: this.props.environment,
      });
    }
    if (!props || !repoData) {
      return h(LoadingView, { icon: "comment-discussion", message: "Loading reviews…" });
    }
    if (!props.repository?.pullRequest) {
      return h(ErrorView, { title: `Pull request #${this.props.number} was not found` });
    }
    return h(AggregatedReviewsContainer, {
      pullRequest: props.repository.pullRequest,
      reportRelayError: this.props.reportRelayError,
      children: ({ errors, summaries, commentThreads, loading, refetch }) => {
        if (errors && errors.length > 0) {
          return errors.map((err, i) =>
            h(ErrorView, {
              key: `error-${i}`,
              title: "Pagination error",
              descriptions: [err.stack],
              environment: this.props.environment,
            }),
          );
        }
        if ((loading || patchPending) && this.presentedToken !== token)
          return h(LoadingView, { icon: "comment-discussion", message: "Loading reviews…" });
        this.presentedToken = token;
        const aggregationResult = { summaries, commentThreads, refetch };
        return this.renderWithResult({
          aggregationResult,
          queryProps: props,
          repoData,
          patch,
          patchError,
        });
      },
      environment: this.props.environment,
    });
  }
  renderWithResult({ aggregationResult, queryProps, repoData, patch, patchError }) {
    return h(
      "span",
      { style: { display: "contents" } },
      patchError &&
        h(ErrorView, { descriptions: [patchError], environment: this.props.environment }),
      h(CommentPositioningContainer, {
        multiFilePatch: patch,
        ...aggregationResult,
        prCommitSha: queryProps.repository.pullRequest.headRefOid,
        localRepository: this.props.repository,
        children: (commentTranslations) => {
          return h(ReviewsController, {
            ...this.props,
            ...aggregationResult,
            commentTranslations,
            localRepository: this.props.repository,
            multiFilePatch: patch,
            repository: queryProps.repository,
            pullRequest: queryProps.repository.pullRequest,
            viewer: queryProps.viewer,
            ...repoData,
            environment: this.props.environment,
          });
        },
        environment: this.props.environment,
      }),
    );
  }
  fetchToken = (loginModel) => loginModel.getToken(this.props.endpoint.getLoginAccount());
  fetchRepositoryData = (repository) => {
    return resolveQuery({
      branches: repository.getBranches(),
      remotes: repository.getRemotes(),
      isAbsent: repository.isAbsent(),
      isLoading: repository.isLoading(),
      isPresent: repository.isPresent(),
      isMerging: repository.isMerging(),
      isRebasing: repository.isRebasing(),
    });
  };
  handleLogin = (token) =>
    this.props.loginModel.setToken(this.props.endpoint.getLoginAccount(), token);
  handleLogout = () => this.props.loginModel.removeToken(this.props.endpoint.getLoginAccount());
  handleTokenRetry = () => this.props.loginModel.didUpdate();
}

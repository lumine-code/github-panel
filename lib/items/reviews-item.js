/** @babel */
/** @jsx h */
import View, { h } from "../etch/view.js";
import { Emitter } from "lumine";
import { getEndpoint } from "../models/endpoint.js";
import ReviewsContainer from "../containers/reviews-container.js";
import RepositoryObservation from "../repository-observation.js";
import LoadingView from "../views/loading-view.js";
import ErrorView from "../views/error-view.js";
import dockItemLocation from "./dock-item-location.js";
import dockPaneItems from "./dock-pane-items.js";
import itemUris from "./pane-item-uris.js";
const { location, allowedLocations } = dockItemLocation;
export default class ReviewsItem extends View {
  static uriPattern = itemUris.REVIEWS_URI_PATTERN;
  static buildURI(params) {
    return itemUris.buildReviewsURI(params);
  }
  static reveal(workspace, uri) {
    return dockPaneItems.revealReviews(workspace, uri);
  }

  constructor(props, children) {
    super(props, children);
    this.emitter = new Emitter();
    this.isDestroyed = false;
    this.state = {
      initThreadID: null,
    };
    this.repositoryObservation = new RepositoryObservation({ onChange: () => this.invalidate() });
    this.repositoryObservation.select(this.props.workdirContextPool, this.props.workdir);
    this.initialize();
  }
  render() {
    this.repositoryObservation.select(this.props.workdirContextPool, this.props.workdir);
    if (this.repositoryObservation.error) {
      return <ErrorView descriptions={[this.repositoryObservation.error.message]} />;
    }
    if (!this.repositoryObservation.isReady)
      return <LoadingView icon="comment-discussion" message="Loading reviews…" />;
    const endpoint = getEndpoint(this.props.host);
    const repository =
      this.props.workdir.length > 0
        ? this.repositoryObservation.repository
        : this.props.workdirContextPool.getAbsentRepository();
    return (
      <ReviewsContainer
        endpoint={endpoint}
        repository={repository}
        initThreadID={this.state.initThreadID}
        {...this.props}
        environment={this.props.environment}
      />
    );
  }
  getTitle() {
    return `Reviews #${this.props.number}`;
  }
  getIconName() {
    return "comment-discussion";
  }
  getDefaultLocation() {
    return location;
  }
  getAllowedLocations() {
    return allowedLocations;
  }
  getPreferredWidth() {
    return 400;
  }
  willDestroy() {
    this.repositoryObservation.dispose();
    /* istanbul ignore else */
    if (!this.isDestroyed) {
      this.emitter.emit("did-destroy");
      this.isDestroyed = true;
      this.emitter.dispose();
    }
  }
  onDidDestroy(callback) {
    return this.emitter.on("did-destroy", callback);
  }
  serialize() {
    return {
      deserializer: "ReviewsStub",
      uri: ReviewsItem.buildURI({
        host: this.props.host,
        owner: this.props.owner,
        repo: this.props.repo,
        number: this.props.number,
        workdir: this.props.workdir,
      }),
    };
  }
  async jumpToThread(id) {
    if (this.state.initThreadID === id) {
      await this.updateState({
        initThreadID: null,
      });
    }
    return this.updateState({
      initThreadID: id,
    });
  }
}

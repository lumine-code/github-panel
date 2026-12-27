/** @babel */
/** @jsx h */
import View, { h } from "../etch/view.js";
import { Range } from "lumine";
import Decoration from "../lumine/decoration.js";
import Marker from "../lumine/marker.js";
import itemUris from "../items/pane-item-uris.js";
import dockPaneItems from "../items/dock-pane-items.js";
export default class CommentGutterDecorationController extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  static defaultProps = {
    extraClasses: [],
  };
  render() {
    const range = Range.fromObject([
      [this.props.commentRow, 0],
      [this.props.commentRow, Infinity],
    ]);
    return (
      <Marker
        key={`github-comment-gutter-decoration-${this.props.threadId}`}
        editor={this.props.editor}
        exclusive={true}
        invalidate="surround"
        bufferRange={range}
        environment={this.props.environment}
      >
        <Decoration
          editor={this.props.editor}
          type="gutter"
          gutterName="github-comment-icon"
          className={`github-panel-editorCommentGutterIcon ${this.props.extraClasses.join(" ")}`}
          omitEmptyLastRow={false}
          environment={this.props.environment}
        >
          <button
            type="button"
            className="icon icon-comment"
            attributes={{ "aria-label": "Open review thread" }}
            onClick={() => this.openReviewThread(this.props.threadId)}
          />
        </Decoration>
      </Marker>
    );
  }
  async openReviewThread(threadId) {
    const uri = itemUris.buildReviewsURI({
      host: this.props.endpoint.getHost(),
      owner: this.props.owner,
      repo: this.props.repo,
      number: this.props.number,
      workdir: this.props.workdir,
    });
    const reviewsItem = dockPaneItems.revealReviews(this.props.workspace, uri);
    // An open can decline, e.g. when the workspace center is full.
    const view = reviewsItem?.whenHydrated ? await reviewsItem.whenHydrated() : reviewsItem;
    return view?.jumpToThread?.(threadId);
  }
}

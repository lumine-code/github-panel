import View, { h } from "../etch/view.js";
export default class ReviewsFooterView extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    return h(
      "footer",
      { className: "github-panel-ReviewsFooterView-footer" },
      h("span", { className: "github-panel-ReviewsFooterView-footerTitle" }, "Reviews"),
      h(
        "span",
        { className: "github-panel-ReviewsFooterView" },
        h(
          "span",
          { className: "github-panel-ReviewsFooterView-commentCount" },
          "Resolved",
          " ",
          h(
            "span",
            { className: "github-panel-ReviewsFooterView-commentsResolved" },
            this.props.commentsResolved,
          ),
          " ",
          "of",
          " ",
          h(
            "span",
            { className: "github-panel-ReviewsFooterView-totalComments" },
            this.props.totalComments,
          ),
          " ",
          "comments",
        ),
        h(
          "progress",
          {
            className: "github-panel-ReviewsFooterView-progessBar",
            value: this.props.commentsResolved,
            max: this.props.totalComments,
          },
          " ",
          "comments",
          " ",
        ),
      ),
      h(
        "button",
        {
          className: "github-panel-ReviewsFooterView-openReviewsButton btn btn-primary",
          onClick: this.props.openReviews,
        },
        "See reviews",
      ),
      h(
        "a",
        {
          href: this.props.pullRequestURL,
          className: "github-panel-ReviewsFooterView-reviewChangesButton btn",
        },
        "Start a new review",
      ),
    );
  }
}

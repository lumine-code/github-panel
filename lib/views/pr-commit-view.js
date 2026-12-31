import View, { h } from "../etch/view.js";
import { emojify } from "../commit-emoji.js";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime.js";
dayjs.extend(relativeTime);
import { autobind } from "../helpers.js";
const avatarAltText = "committer avatar";
export class PrCommitView extends View {
  constructor(props, children) {
    super(props, children);
    this.state = {
      showMessageBody: false,
    };
    autobind(this, "toggleShowCommitMessageBody", "humanizeTimeSince");
    this.initialize();
  }
  toggleShowCommitMessageBody() {
    this.updateState({
      showMessageBody: !this.state.showMessageBody,
    });
  }
  humanizeTimeSince(date) {
    return dayjs(date).fromNow();
  }
  openCommitDetailItem = () =>
    this.props.openCommit({
      sha: this.props.item.sha,
    });
  render() {
    const { messageHeadline, messageBody, shortSha, url } = this.props.item;
    const { avatarUrl, name, date } = this.props.item.committer;
    return h(
      "div",
      { className: "github-panel-PrCommitView-container" },
      h(
        "div",
        { className: "github-panel-PrCommitView-commit" },
        h(
          "h3",
          { className: "github-panel-PrCommitView-title" },
          this.props.onBranch
            ? h(
                "button",
                {
                  className: "github-panel-PrCommitView-messageHeadline is-button",
                  onClick: this.openCommitDetailItem,
                },
                emojify(messageHeadline),
              )
            : h(
                "span",
                { className: "github-panel-PrCommitView-messageHeadline" },
                emojify(messageHeadline),
              ),
          messageBody
            ? h(
                "button",
                {
                  className: "github-panel-PrCommitView-moreButton",
                  onClick: this.toggleShowCommitMessageBody,
                },
                this.state.showMessageBody ? "hide" : "show",
                " more...",
              )
            : null,
        ),
        h(
          "div",
          { className: "github-panel-PrCommitView-meta" },
          h("img", {
            className: "github-panel-PrCommitView-avatar",
            src: avatarUrl || null,
            alt: avatarAltText,
            title: avatarAltText,
          }),
          h(
            "span",
            { className: "github-panel-PrCommitView-metaText" },
            name,
            " committed ",
            this.humanizeTimeSince(date),
          ),
        ),
        this.state.showMessageBody
          ? h("pre", { className: "github-panel-PrCommitView-moreText" }, emojify(messageBody))
          : null,
      ),
      h(
        "div",
        { className: "github-panel-PrCommitView-sha" },
        h("a", { href: url, title: `open commit ${shortSha} on GitHub.com` }, shortSha),
      ),
    );
  }
}
export default PrCommitView;

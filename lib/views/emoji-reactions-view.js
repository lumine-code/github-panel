import View, { h, iconClasses } from "../etch/view.js";
import cx from "classnames";
import ReactionPickerController from "../controllers/reaction-picker-controller.js";
import Tooltip from "../lumine/tooltip.js";
import RefHolder from "../models/ref-holder.js";
import { reactionTypeToEmoji } from "../helpers.js";
export class BareEmojiReactionsView extends View {
  constructor(props, children) {
    super(props, children);
    this.refAddButton = new RefHolder();
    this.refTooltip = new RefHolder();
    this.initialize();
  }
  render() {
    const viewerReacted = this.props.reactable.reactionGroups
      .filter((group) => group.viewerHasReacted)
      .map((group) => group.content);
    const { reactionGroups } = this.props.reactable;
    const showAddButton =
      reactionGroups.length === 0 || reactionGroups.some((g) => g.users.totalCount === 0);
    return h(
      "div",
      { className: "github-panel-EmojiReactions btn-toolbar" },
      showAddButton &&
        h(
          "div",
          { className: "btn-group" },
          h("button", {
            type: "button",
            className: `github-panel-EmojiReactions-add btn ${iconClasses("smiley")}`,
            attributes: { "aria-label": "Add reaction" },
            ref: this.refAddButton.setter,
            disabled: !this.props.reactable.viewerCanReact,
          }),
          h(
            Tooltip,
            {
              manager: this.props.tooltips,
              target: this.refAddButton,
              trigger: "click",
              className: "github-panel-Popover",
              refTooltip: this.refTooltip,
              environment: this.props.environment,
            },
            h(ReactionPickerController, {
              viewerReacted,
              addReaction: this.props.addReaction,
              removeReaction: this.props.removeReaction,
              tooltipHolder: this.refTooltip,
              environment: this.props.environment,
            }),
          ),
        ),
      h(
        "div",
        { className: "btn-group" },
        this.props.reactable.reactionGroups.map((group) => {
          const emoji = reactionTypeToEmoji[group.content];
          if (!emoji) {
            return null;
          }
          if (group.users.totalCount === 0) {
            return null;
          }
          const className = cx(
            "github-panel-EmojiReactions-group",
            "btn",
            group.content.toLowerCase(),
            { selected: group.viewerHasReacted },
          );
          const toggle = !group.viewerHasReacted
            ? () => this.props.addReaction(group.content)
            : () => this.props.removeReaction(group.content);
          const disabled = !this.props.reactable.viewerCanReact;
          return h(
            "button",
            { key: group.content, className, onClick: toggle, disabled },
            reactionTypeToEmoji[group.content],
            " \xA0 ",
            group.users.totalCount,
          );
        }),
      ),
    );
  }
}
export default BareEmojiReactionsView;

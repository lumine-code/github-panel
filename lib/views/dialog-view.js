import View, { h, Fragment } from "../etch/view.js";
import cx from "classnames";
import Commands, { Command } from "../lumine/commands.js";
import Panel from "../lumine/panel.js";
import { TabbableButton } from "./tabbable.js";
export default class DialogView extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  static defaultProps = {
    acceptEnabled: true,
    acceptText: "Accept",
  };
  render() {
    return h(
      Panel,
      {
        workspace: this.props.workspace,
        location: "modal",
        options: {
          className: "dialog-panel",
          autoFocus: true,
          dismissOnBlur: () => !this.props.inProgress,
        },
        onDidChangeVisible: (visible, panel) => {
          if (
            !visible &&
            !panel.destroyed &&
            !panel.flowTransition &&
            !this.destroyed &&
            !this.props.inProgress
          )
            this.props.cancel();
        },
        environment: this.props.environment,
      },
      h(
        "div",
        {
          className: "github-panel-Dialog dialog-form",
          role: "dialog",
          attributes: {
            "aria-label": this.props.prompt || this.props.acceptText,
            "aria-busy": String(Boolean(this.props.inProgress)),
          },
        },
        h(
          Commands,
          {
            registry: this.props.commands,
            target: ".github-panel-Dialog",
            environment: this.props.environment,
          },
          h(Command, {
            command: "core:confirm",
            isAvailable: () => Boolean(this.props.acceptEnabled && !this.props.inProgress),
            callback: () => {
              if (this.props.acceptEnabled && !this.props.inProgress) return this.props.accept();
            },
            environment: this.props.environment,
          }),
          h(Command, {
            command: "core:cancel",
            isAvailable: () => !this.props.inProgress,
            callback: () => {
              if (!this.props.inProgress) this.props.cancel();
            },
            environment: this.props.environment,
          }),
        ),
        this.props.prompt &&
          h(
            "header",
            { className: "dialog-header" },
            h("h1", { className: "github-panel-DialogPrompt dialog-title" }, this.props.prompt),
          ),
        h("main", { className: "github-panel-DialogForm dialog-body" }, this.props.children),
        h(
          "div",
          { className: "github-panel-DialogInfo dialog-status", role: "status" },
          this.props.progressMessage &&
            this.props.inProgress &&
            h(
              Fragment,
              null,
              h("span", { className: "inline-block loading loading-spinner-small" }),
              h(
                "span",
                { className: "github-panel-DialogProgress-message" },
                this.props.progressMessage,
              ),
            ),
          this.props.error &&
            h(
              "div",
              { className: "text-error" },
              this.props.error.userMessage || this.props.error.message,
            ),
        ),
        h(
          "footer",
          { className: "github-panel-DialogFooter dialog-footer" },
          h(
            "div",
            { className: "github-panel-DialogButtons dialog-actions" },
            h(
              TabbableButton,
              {
                tabGroup: this.props.tabGroup,
                commands: this.props.commands,
                className: "btn github-panel-Dialog-cancelButton",
                onClick: this.props.cancel,
                disabled: this.props.inProgress,
                environment: this.props.environment,
              },
              "Cancel",
            ),
            h(TabbableButton, {
              tabGroup: this.props.tabGroup,
              commands: this.props.commands,
              className: cx(
                "btn btn-primary github-panel-Dialog-acceptButton",
                this.props.acceptClassName,
              ),
              onClick: this.props.accept,
              disabled: this.props.inProgress || !this.props.acceptEnabled,
              children: this.props.acceptText,
              environment: this.props.environment,
            }),
          ),
        ),
      ),
    );
  }
}

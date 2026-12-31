import View, { h } from "../etch/view.js";
import DialogView from "./dialog-view.js";
import RepositoryHomeSelectionView from "./repository-home-selection-view.js";
import DirectorySelect from "./directory-select.js";
import RemoteConfigurationView from "./remote-configuration-view.js";
import TabGroup from "../tab-group.js";
import { TabbableInput, makeTabbable } from "./tabbable.js";
import SelectBox from "./select-box.js";
import Octicon from "../lumine/octicon.js";
const TabbableFolderSelect = makeTabbable(SelectBox);
const DIALOG_TEXT = {
  create: {
    heading: "Create GitHub repository",
    hostPath: "Destination path",
    progressMessage: "Creating repository...",
    acceptText: "Create",
  },
  publish: {
    heading: "Publish GitHub repository",
    hostPath: "Local path",
    progressMessage: "Publishing repository...",
    acceptText: "Publish",
  },
};
export default class CreateDialogView extends View {
  static defaultProps = {
    publishDirectories: [],
    pathEditable: false,
  };
  constructor(props, children) {
    super(props, children);
    this.tabGroup = new TabGroup();
    this.initialize();
  }
  render() {
    const text = DIALOG_TEXT[this.props.request.identifier];
    return h(
      DialogView,
      {
        prompt: text.heading,
        progressMessage: text.progressMessage,
        acceptEnabled: this.props.acceptEnabled,
        acceptText: text.acceptText,
        accept: this.props.accept,
        cancel: this.props.request.cancel,
        tabGroup: this.tabGroup,
        inProgress: this.props.inProgress,
        error: this.props.error,
        workspace: this.props.workspace,
        commands: this.props.commands,
        environment: this.props.environment,
      },
      h(
        "div",
        { className: "github-panel-Create-repo dialog-field" },
        h("span", { className: "dialog-label" }, "Repository"),
        h(RepositoryHomeSelectionView, {
          tabGroup: this.tabGroup,
          commands: this.props.commands,
          autofocusName: true,
          user: this.props.user,
          nameBuffer: this.props.repoName,
          selectedOwnerID: this.props.selectedOwnerID,
          didChangeOwnerID: this.props.didChangeOwnerID,
          isLoading: this.props.isLoading,
          disabled: this.props.inProgress,
          environment: this.props.environment,
        }),
      ),
      h(
        "div",
        { className: "github-panel-Create-visibility" },
        h(
          "span",
          { className: "github-panel-Create-visibilityHeading dialog-label" },
          "Visibility",
        ),
        h(
          "label",
          { className: "github-panel-Create-visibilityOption input-label" },
          h(TabbableInput, {
            tabGroup: this.tabGroup,
            commands: this.props.commands,
            className: "input-radio",
            type: "radio",
            name: "visibility",
            value: "PUBLIC",
            checked: this.props.selectedVisibility === "PUBLIC",
            disabled: this.props.inProgress,
            onChange: this.didChangeVisibility,
            environment: this.props.environment,
          }),
          h(Octicon, { icon: "globe", environment: this.props.environment }),
          "Public",
        ),
        h(
          "label",
          { className: "github-panel-Create-visibilityOption input-label" },
          h(TabbableInput, {
            tabGroup: this.tabGroup,
            commands: this.props.commands,
            className: "input-radio",
            type: "radio",
            name: "visibility",
            value: "PRIVATE",
            checked: this.props.selectedVisibility === "PRIVATE",
            disabled: this.props.inProgress,
            onChange: this.didChangeVisibility,
            environment: this.props.environment,
          }),
          h(Octicon, { icon: "mirror-private", environment: this.props.environment }),
          "Private",
        ),
      ),
      h(
        "div",
        { className: "github-panel-Create-localPath dialog-field" },
        h("span", { className: "dialog-label" }, text.hostPath),
        this.props.request.identifier === "publish" &&
          this.props.publishDirectories.length > 1 &&
          h(
            "div",
            { className: "dialog-field" },
            h("p", { className: "dialog-description" }, "Choose one selected folder to publish."),
            h(TabbableFolderSelect, {
              tabGroup: this.tabGroup,
              commands: this.props.commands,
              ariaLabel: "Folder to publish",
              disabled: this.props.inProgress,
              items: [
                { value: "", label: "Choose a folder…", disabled: true },
                ...this.props.publishDirectories.map((directory) => ({
                  value: directory,
                  label: directory,
                })),
              ],
              value: this.props.localPath.getText(),
              onDidChange: this.props.didSelectPublishDirectory,
              environment: this.props.environment,
            }),
          ),
        this.props.request.identifier === "publish" &&
          this.props.pathEditable &&
          h(
            "p",
            { className: "dialog-description" },
            "Choose the existing local folder to publish on GitHub.",
          ),
        h(DirectorySelect, {
          tabGroup: this.tabGroup,
          commands: this.props.commands,
          buffer: this.props.localPath,
          disabled:
            this.props.inProgress ||
            (this.props.request.identifier === "publish" && !this.props.pathEditable),
          ariaLabel: text.hostPath,
          environment: this.props.environment,
        }),
      ),
      h(RemoteConfigurationView, {
        tabGroup: this.tabGroup,
        commands: this.props.commands,
        currentProtocol: this.props.selectedProtocol,
        didChangeProtocol: this.props.didChangeProtocol,
        sourceRemoteBuffer: this.props.sourceRemoteName,
        disabled: this.props.inProgress,
        environment: this.props.environment,
      }),
    );
  }
  didMount() {
    this.tabGroup.autofocus();
  }
  didChangeVisibility = (event) => this.props.didChangeVisibility(event.target.value);
}

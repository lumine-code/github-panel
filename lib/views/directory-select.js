import View, { h, iconClasses } from "../etch/view.js";
import { TabbableTextEditor, TabbableButton } from "./tabbable.js";
export default class DirectorySelect extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  static defaultProps = {
    disabled: false,
  };
  render() {
    return h(
      "div",
      { className: "github-panel-Dialog-row" },
      h(TabbableTextEditor, {
        tabGroup: this.props.tabGroup,
        commands: this.props.commands,
        className: "github-panel-DirectorySelect-destinationPath",
        mini: true,
        ariaLabel: this.props.ariaLabel || "Directory",
        readOnly: this.props.disabled,
        buffer: this.props.buffer,
        environment: this.props.environment,
      }),
      h(TabbableButton, {
        tabGroup: this.props.tabGroup,
        commands: this.props.commands,
        className: `btn ${iconClasses("file-directory")} github-panel-Dialog-rightBumper`,
        attributes: { "aria-label": "Choose directory" },
        disabled: this.props.disabled,
        onClick: this.chooseDirectory,
        environment: this.props.environment,
      }),
    );
  }
  chooseDirectory = async () => {
    const folder = await lumine.window.pickFolder();
    if (folder) this.props.buffer.setText(folder[0]);
  };
}

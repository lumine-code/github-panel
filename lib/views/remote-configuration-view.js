import View, { h } from "../etch/view.js";
import cx from "classnames";
import { TabbableInput, TabbableSummary, TabbableTextEditor } from "./tabbable.js";
export default class RemoteConfigurationView extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    const httpsClassName = cx(
      "github-panel-RemoteConfiguration-protocolOption",
      "github-panel-RemoteConfiguration-protocolOption--https",
      "input-label",
    );
    const sshClassName = cx(
      "github-panel-RemoteConfiguration-protocolOption",
      "github-panel-RemoteConfiguration-protocolOption--ssh",
      "input-label",
    );
    return h(
      "details",
      { className: "github-panel-RemoteConfiguration-details" },
      h(
        TabbableSummary,
        {
          tabGroup: this.props.tabGroup,
          commands: this.props.commands,
          environment: this.props.environment,
        },
        "Advanced",
      ),
      h(
        "div",
        { className: "dialog-body" },
        h(
          "div",
          { className: "github-panel-RemoteConfiguration-protocol" },
          h(
            "span",
            { className: "github-panel-RemoteConfiguration-protocolHeading dialog-label" },
            "Protocol",
          ),
          h(
            "label",
            { className: httpsClassName },
            h(TabbableInput, {
              tabGroup: this.props.tabGroup,
              commands: this.props.commands,
              className: "input-radio",
              type: "radio",
              name: "protocol",
              value: "https",
              checked: this.props.currentProtocol === "https",
              disabled: this.props.disabled,
              onChange: this.handleProtocolChange,
              environment: this.props.environment,
            }),
            "HTTPS",
          ),
          h(
            "label",
            { className: sshClassName },
            h(TabbableInput, {
              tabGroup: this.props.tabGroup,
              commands: this.props.commands,
              className: "input-radio",
              type: "radio",
              name: "protocol",
              value: "ssh",
              checked: this.props.currentProtocol === "ssh",
              disabled: this.props.disabled,
              onChange: this.handleProtocolChange,
              environment: this.props.environment,
            }),
            "SSH",
          ),
        ),
        h(
          "div",
          { className: "github-panel-RemoteConfiguration-sourceRemote" },
          h(
            "label",
            { className: "dialog-field" },
            h("span", { className: "dialog-label" }, "Source remote name"),
            h(TabbableTextEditor, {
              tabGroup: this.props.tabGroup,
              commands: this.props.commands,
              className: "github-panel-RemoteConfiguration-sourceRemoteName",
              mini: true,
              ariaLabel: "Source remote name",
              readOnly: this.props.disabled,
              autoWidth: false,
              buffer: this.props.sourceRemoteBuffer,
              environment: this.props.environment,
            }),
          ),
        ),
      ),
    );
  }
  handleProtocolChange = (event) => {
    this.props.didChangeProtocol(event.target.value);
  };
}

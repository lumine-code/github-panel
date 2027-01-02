import View, { h, iconClasses } from "../etch/view.js";
import cx from "classnames";

export default class Octicon extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    const { icon, ...others } = this.props;
    const classes = cx(iconClasses(icon), others.className);

    return h("span", { ...others, className: classes });
  }
}

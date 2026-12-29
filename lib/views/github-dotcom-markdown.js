/** @babel */
/** @jsx h */
import View, { h } from "../etch/view.js";
import { CompositeDisposable, Disposable } from "lumine";
import {
  handleClickEvent,
  openIssueishLinkInNewTab,
  openLinkInBrowser,
  getDataFromGithubUrl,
} from "./issueish-link.js";
import UserMentionTooltipItem from "../items/user-mention-tooltip-item.js";
import IssueishTooltipItem from "../items/issueish-tooltip-item.js";
import { renderMarkdown } from "../helpers.js";
export class BareGithubDotcomMarkdown extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  static defaultProps = {
    className: "",
    handleClickEvent,
    openIssueishLinkInNewTab,
    openLinkInBrowser,
  };
  didMount() {
    this.commandSubscriptions = lumine.commands.add(this.component, {
      "github-panel:open-link-in-new-tab": {
        description: "Open the link under the pointer in a new editor tab.",
        isAvailable: (event) => Boolean(event.target.closest?.(".issue-link")?.dataset.url),
        didDispatch: this.openLinkInNewTab,
      },
      "github-panel:open-link-in-browser": {
        description: "Open the link under the pointer in the system browser.",
        isAvailable: (event) =>
          Boolean(event.target.closest?.(".issue-link")?.getAttribute("href")),
        didDispatch: this.openLinkInBrowser,
      },
      "github-panel:open-link-in-this-tab": {
        description: "Follow the link under the pointer in this tab.",
        isAvailable: (event) =>
          Boolean(
            event.target.closest?.(".issue-link")?.dataset.url && this.props.switchToIssueish,
          ),
        didDispatch: this.openLinkInThisTab,
      },
    });
    this.setupComponentHandlers();
    this.setupTooltipHandlers();
  }
  didUpdate(previous) {
    if (
      previous.html !== this.props.html ||
      previous.relayEnvironment !== this.props.relayEnvironment
    )
      this.setupTooltipHandlers();
  }
  setupComponentHandlers() {
    const component = this.component;
    component.addEventListener("click", this.handleClick);
    this.componentHandlers = new Disposable(() => {
      component.removeEventListener("click", this.handleClick);
    });
  }
  setupTooltipHandlers() {
    if (this.tooltipSubscriptions) {
      this.tooltipSubscriptions.dispose();
    }
    this.tooltipSubscriptions = new CompositeDisposable();
    this.component.querySelectorAll(".user-mention").forEach((node) => {
      const item = new UserMentionTooltipItem(node.textContent, this.props.relayEnvironment);
      this.tooltipSubscriptions.add(
        lumine.tooltips.add(node, {
          trigger: "hover",
          delay: 0,
          class: "github-panel-Popover",
          item,
        }),
      );
      this.tooltipSubscriptions.add(new Disposable(() => item.destroy()));
    });
    this.component.querySelectorAll(".issue-link").forEach((node) => {
      const item = new IssueishTooltipItem(node.getAttribute("href"), this.props.relayEnvironment);
      this.tooltipSubscriptions.add(
        lumine.tooltips.add(node, {
          trigger: "hover",
          delay: 0,
          class: "github-panel-Popover",
          item,
        }),
      );
      this.tooltipSubscriptions.add(new Disposable(() => item.destroy()));
    });
  }
  willDestroy() {
    this.commandSubscriptions.dispose();
    this.componentHandlers.dispose();
    this.tooltipSubscriptions && this.tooltipSubscriptions.dispose();
  }
  render() {
    return (
      <div
        className={`github-panel-DotComMarkdownHtml native-key-bindings ${this.props.className}`}
        tabIndex="-1"
        ref={(c) => {
          this.component = c;
        }}
        innerHTML={this.props.html}
      />
    );
  }
  handleClick = (event) => {
    // Clicks on a rendered equation can originate on an SVG glyph.
    const link = event.target.closest?.("[data-url]");
    if (!link?.dataset.url || !this.component.contains(link)) return null;
    return this.props.handleClickEvent(event, link.dataset.url);
  };
  openLinkInNewTab = (event) => {
    const link = event.target.closest?.(".issue-link");
    if (link) return this.props.openIssueishLinkInNewTab(link.dataset.url);
  };
  openLinkInThisTab = (event) => {
    const link = event.target.closest?.(".issue-link");
    if (!link) return;
    const { repoOwner, repoName, issueishNumber } = getDataFromGithubUrl(link.dataset.url);
    this.props.switchToIssueish(repoOwner, repoName, issueishNumber);
  };
  openLinkInBrowser = (event) => {
    const link = event.target.closest?.(".issue-link");
    if (link) return this.props.openLinkInBrowser(link.getAttribute("href"));
  };
}
export default class GithubDotcomMarkdown extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  deriveState() {
    const { html, markdown } = this.props;
    if (html == null && markdown && this.state.markdown === markdown) return;
    this.mathRequest?.abort();
    this.mathRequest = null;
    // GitHub supplies already rendered HTML for issues, PRs and comments.
    // Only check run summaries supply Markdown that we parse ourselves.
    if (html != null || !markdown) {
      this.state = { html: html ?? "" };
      return;
    }
    const math = lumine.tools.markdown.mayContainMath(markdown)
      ? lumine.tools.markdown.createMathRenderer()
      : null;
    const rendered = renderMarkdown(markdown, math);
    if (!math?.hasMath) {
      this.state = { markdown, html: rendered };
      return;
    }
    // Show readable text during a cold load. Keep the markup inert until
    // completion so images and tooltip subscriptions are mounted only once.
    const template = document.createElement("template");
    template.innerHTML = rendered;
    const text = document.createElement("span");
    text.textContent = template.content.textContent;
    this.state = { markdown, html: text.innerHTML };
    this.mathRequest = new AbortController();
    void this.finishMath(math, template, this.mathRequest.signal);
  }
  async finishMath(math, template, signal) {
    try {
      await math.apply(template.content, { signal });
    } catch (error) {
      if (signal.aborted) return;
      console.error("Could not typeset the GitHub check summary", error);
      this.mathRequest = null;
      return;
    }
    if (signal.aborted) return;
    this.mathRequest = null;
    this.updateState({ html: template.innerHTML, withMath: true });
  }
  willDestroy() {
    this.mathRequest?.abort();
  }
  render() {
    return (
      <BareGithubDotcomMarkdown
        {...this.props}
        className={
          this.state.withMath
            ? `${this.props.className ?? ""} github-panel-DotComMarkdownHtml--math`
            : this.props.className
        }
        relayEnvironment={this.props.environment}
        html={this.state.html}
        environment={this.props.environment}
      />
    );
  }
}

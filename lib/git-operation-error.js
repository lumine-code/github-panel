export function reportGitOperationError(error, title) {
  if (error.code === "ERR_GIT_OPERATION_CANCELLED") return;
  if (error.outcome === "not-started") {
    lumine.notifications.addWarning(title, {
      detail: error.message,
      persistent: true,
    });
  } else {
    lumine.notifications.addError(title, {
      detail: error.stderr || error.message,
      persistent: true,
    });
  }
}

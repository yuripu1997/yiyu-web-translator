/** 扩展内部消息类型。 */
export const MSG = {
  // content → background
  TRANSLATE: "yy:translate",
  CANCEL: "yy:cancel",
  PAGE_STATE: "yy:page-state",
  OPEN_OPTIONS: "yy:open-options",
  // popup/options → background
  GET_TAB_STATE: "yy:get-tab-state",
  TEST_SERVICE: "yy:test-service",
  LIST_MODELS: "yy:list-models",
  CLEAR_CACHE: "yy:clear-cache",
  CACHE_INFO: "yy:cache-info",
  GET_USAGE: "yy:get-usage",
  VERSION: "yy:version",
  TEST_PROXY: "yy:test-proxy",
  // background/popup → content
  PING: "yy:ping",
  TOGGLE: "yy:toggle",
  START: "yy:start",
  RESTORE: "yy:restore",
  RETRY: "yy:retry",
  SET_MODE: "yy:set-mode",
  STATE: "yy:state",
  TRANSLATE_SELECTION: "yy:translate-selection",
  TRANSLATE_INPUT: "yy:translate-input",
};

/** 页面翻译状态（content 广播给 popup / 角标）。 */
export const PAGE_STATUS = {
  IDLE: "idle",
  TRANSLATING: "translating",
  DONE: "done",
  ERROR: "error",
};

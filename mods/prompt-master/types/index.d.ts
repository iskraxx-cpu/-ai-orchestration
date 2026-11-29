declare module 'claude-code' {
  interface PluginState {
    'prompt-master': {
      /** Armed for one send: the next prompt the person sends is rewritten. */
      isArmed: boolean
      /** A rewrite is running. */
      isBusy: boolean
      /** The draft as it was before an in-box rewrite, for "Вернуть черновик". */
      original: string | null
    }
  }
}

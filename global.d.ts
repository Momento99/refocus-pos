declare global {
  interface Window {
    system?: {
      getTerminal: () => Promise<string>;
    };
  }
}

export {};

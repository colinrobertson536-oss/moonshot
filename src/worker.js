self.onmessage = ({data}) => {
  try {
    const result = data.replay ? MoonHistory.run(data.payload, data.settings) : MoonEngine.search(data.payload, data.settings);
    self.postMessage({result});
  } catch(e) {
    self.postMessage({error: e.message});
  }
};

// Worker timers are not throttled while the recorder tab is hidden during a countdown.
self.onmessage = ({ data: ms }) => { setInterval(() => self.postMessage(0), ms); };

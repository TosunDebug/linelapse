# Contributing

- Run the tests with `node --test`. They need Node 20 or newer and `git`.
- linelapse has no runtime dependencies. Keep it that way: use Node's standard library.
- Add a test for every behavior change.
- For agent detection, only explicit traces count (trailers, bot accounts, tool footers). Link to a real public commit that shows the trace.

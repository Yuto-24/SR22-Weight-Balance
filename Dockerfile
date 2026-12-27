FROM node:22-bookworm-slim
WORKDIR /app
COPY server.cjs .
COPY web/index.html web/style.css web/balance.js web/aircraft.js web/kyushu.js web/performance.js web/handoff.js web/app.js ./web/
COPY web/charts/RJ??.png ./web/charts/
USER node
EXPOSE 13222
HEALTHCHECK --interval=15s --timeout=4s --start-period=5s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:13222/wb/').then(async r=>{if(r.status!==200 || !r.headers.get('content-type')?.startsWith('text/html') || !(await r.text()).trim()) process.exit(1)}).catch(()=>process.exit(1))"]
CMD ["node", "server.cjs", "--container"]

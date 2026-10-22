// diagnose-socket.jsx — standalone socket diagnostic for the MCP bridge.
// Run via File > Scripts > Run Script File... The result appears as an alert.
(function () {
    var report = [];
    report.push("AE version: " + app.version);
    report.push("Socket type: " + (typeof Socket));

    function tryVariant(port, enc) {
        var s = new Socket();
        var ok = false;
        var err = "";
        try {
            ok = (enc === null) ? s.listen(port) : s.listen(port, enc);
        } catch (e) { err = "threw: " + e.toString(); }
        if (!ok && !err) { err = s.error ? ("error: " + s.error) : "returned false (no error message)"; }
        try { s.close(); } catch (e2) {}
        return "listen(" + port + (enc === null ? "" : ", '" + enc + "'") + ") -> " + (ok ? "OK" : "FAILED " + err);
    }

    report.push(tryVariant(8790, "UTF-8"));
    report.push(tryVariant(8790, "BINARY"));
    report.push(tryVariant(8790, null));
    report.push(tryVariant(18790, null)); // high port, in case low range is blocked

    // Outbound test: can we open a client socket at all? (Distinguishes
    // "sockets fully blocked" from "only listening blocked".)
    var c = new Socket();
    var outOk = false;
    try { outOk = c.open("127.0.0.1:1", "BINARY"); } catch (e3) {}
    try { c.close(); } catch (e4) {}
    // Refused is fine — we only care that the call is permitted
    report.push("outbound socket call permitted: " + (typeof c.error === "string" ? "yes (error: " + (c.error || "none") + ")" : "unknown") + ", connected: " + outOk);

    alert(report.join("\n"));
})();

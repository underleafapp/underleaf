export const onRequest: PagesFunction = async () => {
  console.log("--> ENTERED test_fetch endpoint");
  const startTime = Date.now();
  try {
    console.log("--> Fetching Google AI API...");
    const googleRes = await fetch("https://generativelanguage.googleapis.com/");
    const googleStatus = googleRes.status;
    
    console.log("--> Fetching Groq API...");
    const groqRes = await fetch("https://api.groq.com/");
    const groqStatus = groqRes.status;

    const duration = Date.now() - startTime;
    console.log("--> Fetch successful!", { googleStatus, groqStatus, duration });

    return new Response(JSON.stringify({
      googleStatus,
      groqStatus,
      duration,
      message: "Outbound fetch works!"
    }), {
      headers: { "Content-Type": "application/json" }
    });
  } catch (err: any) {
    console.error("--> Fetch failed:", err.stack || err.message || err);
    return new Response(JSON.stringify({
      error: err.message,
      stack: err.stack
    }), {
      status: 500,
      headers: { "Content-Type": "application/json" }
    });
  }
}

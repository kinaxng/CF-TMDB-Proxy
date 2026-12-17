// TMDB Proxy - EdgeOne Edge Functions 移植版
// 原项目: https://github.com/kinaxng/CF-TMDB-Proxy (Cloudflare Workers)

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key',
  'Cross-Origin-Resource-Policy': 'cross-origin'
};

function rewriteConfigImages(payload, origin) {
  if (!payload || typeof payload !== 'object' || !payload.images) return payload;
  const proxyBase = `${origin.replace(/\/$/, '')}/t/p/`;
  payload.images.base_url = proxyBase;
  payload.images.secure_base_url = proxyBase;
  return payload;
}

export async function onRequest(context) {
  const request = context.request;
  const url = new URL(request.url);
  const pathname = url.pathname;
  const search = url.search;

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  const API_KEY =
    request.headers.get('X-API-Key') ||
    url.searchParams.get('api_key') ||
    url.searchParams.get('key') ||
    '';

  const userAgent = request.headers.get('User-Agent') || '';
  const clientIP =
    request.headers.get('EO-Client-IP') ||
    request.headers.get('X-Forwarded-For') ||
    'unknown';
  const country =
    (context.request && context.request.eo && context.request.eo.geo && context.request.eo.geo.countryName) ||
    request.headers.get('EO-Client-Country') ||
    'unknown';

  const suspiciousUA = ['curl', 'wget', 'python', 'scrapy', 'spider'];
  const isSuspicious = suspiciousUA.some(ua => userAgent.toLowerCase().includes(ua));

  if ((userAgent.toLowerCase().includes('bot') && !userAgent.includes('googlebot')) ||
      (isSuspicious && !userAgent.includes('Mozilla'))) {
    return new Response(getFake404HTML(), {
      status: 404,
      headers: { 'Content-Type': 'text/html; charset=utf-8', ...corsHeaders }
    });
  }

  const blockedCountries = [];
  if (blockedCountries.includes(country)) {
    return new Response(getFake404HTML(), {
      status: 404,
      headers: { 'Content-Type': 'text/html; charset=utf-8', ...corsHeaders }
    });
  }

  if (pathname === '/admin/status' && API_KEY && API_KEY.length === 32) {
    return new Response(JSON.stringify({
      status: 'active',
      version: '2.0.0-edgeone',
      endpoints: { images: '/t/p/{size}/{path}', api: '/3/{endpoint}' },
      client_info: { ip: clientIP, country: country, ua: userAgent.substring(0, 50) },
      security: { api_key_provided: true, request_secure: true },
      performance: { cache_enabled: true },
      timestamp: new Date().toISOString()
    }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders }
    });
  }

  if (pathname === '/health' || pathname === '/ping') {
    return new Response(JSON.stringify({
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: 'active'
    }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders }
    });
  }

  if (pathname === '/' || pathname === '') {
    return new Response(getFake404HTML(), {
      status: 404,
      headers: { 'Content-Type': 'text/html; charset=utf-8', ...corsHeaders }
    });
  }

  // 图片代理 /t/p/*
  if (pathname.startsWith('/t/p/')) {
    try {
      const imageUrl = `https://image.tmdb.org${pathname}`;
      const response = await fetch(imageUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; TMDB-Proxy/1.0)',
          'Accept': 'image/*'
        }
      });

      if (!response.ok) {
        return new Response(getFake404HTML(), {
          status: 404,
          headers: { 'Content-Type': 'text/html; charset=utf-8', ...corsHeaders }
        });
      }

      const headers = {
        'Cache-Control': 'public, max-age=604800, immutable',
        ...corsHeaders
      };
      const contentType = response.headers.get('Content-Type');
      if (contentType) headers['Content-Type'] = contentType;
      const etag = response.headers.get('ETag');
      if (etag) headers['ETag'] = etag;
      const lastModified = response.headers.get('Last-Modified');
      if (lastModified) headers['Last-Modified'] = lastModified;
      const contentLength = response.headers.get('Content-Length');
      if (contentLength) headers['Content-Length'] = contentLength;

      return new Response(response.body, {
        status: response.status,
        headers
      });
    } catch (error) {
      return new Response(getFake404HTML(), {
        status: 404,
        headers: { 'Content-Type': 'text/html; charset=utf-8', ...corsHeaders }
      });
    }
  }

  // API 代理 /3/*
  if (pathname.startsWith('/3/')) {
    if (!API_KEY) {
      return new Response(getFake404HTML(), {
        status: 404,
        headers: { 'Content-Type': 'text/html; charset=utf-8', ...corsHeaders }
      });
    }

    try {
      let apiUrl = `https://api.tmdb.org${pathname}${search}`;
      if (!search.includes('api_key=')) {
        const separator = search ? '&' : '?';
        apiUrl += `${separator}api_key=${API_KEY}`;
      }

      const response = await fetch(apiUrl, {
        method: request.method,
        headers: { 'Accept': 'application/json' }
      });

      let responseText = await response.text();
      const cacheTime = pathname.includes('configuration') ? 3600 :
                        pathname.includes('search') ? 300 :
                        pathname.includes('popular') ? 1800 : 600;

      if (pathname.startsWith('/3/configuration')) {
        try {
          responseText = JSON.stringify(rewriteConfigImages(JSON.parse(responseText), url.origin));
        } catch (err) {
          // 解析失败则保持原样
        }
      }

      return new Response(responseText, {
        status: response.status,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': `public, max-age=${cacheTime}`,
          ...corsHeaders
        }
      });
    } catch (error) {
      return new Response(JSON.stringify({ error: 'Service temporarily unavailable' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json', ...corsHeaders }
      });
    }
  }

  return new Response(getFake404HTML(), {
    status: 404,
    headers: { 'Content-Type': 'text/html; charset=utf-8', ...corsHeaders }
  });
}

export default onRequest;

function getFake404HTML() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>404 Not Found</title>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            background: #f8f9fa; color: #212529; line-height: 1.6; min-height: 100vh;
            display: flex; align-items: center; justify-content: center;
        }
        .error-container { text-align: center; max-width: 600px; padding: 2rem; }
        .error-code { font-size: 8rem; font-weight: 300; color: #6c757d; margin-bottom: 1rem; line-height: 1; }
        .error-title { font-size: 2rem; font-weight: 400; color: #495057; margin-bottom: 1rem; }
        .error-message { font-size: 1.1rem; color: #6c757d; margin-bottom: 2rem; }
        .error-details {
            background: #e9ecef; border-radius: 8px; padding: 1rem; margin: 1.5rem 0;
            font-family: 'Courier New', monospace; font-size: 0.9rem; color: #495057; text-align: left;
        }
        .back-link {
            display: inline-block; padding: 0.75rem 1.5rem; background: #007bff; color: white;
            text-decoration: none; border-radius: 4px; transition: background-color 0.2s;
        }
        .back-link:hover { background: #0056b3; }
        .footer { margin-top: 3rem; font-size: 0.9rem; color: #adb5bd; }
        .server-info { margin-top: 1rem; font-size: 0.8rem; color: #ced4da; }
    </style>
</head>
<body>
    <div class="error-container">
        <div class="error-code">404</div>
        <h1 class="error-title">Page Not Found</h1>
        <p class="error-message">The requested resource could not be found on this server.</p>

        <div class="error-details">
            <strong>Error Details:</strong><br>
            • Request Method: GET<br>
            • Request URL: ${new Date().toISOString().split('T')[0]}<br>
            • Server: EdgeOne Edge Functions<br>
            • Timestamp: ${new Date().toISOString()}
        </div>

        <p style="color: #6c757d; margin: 1.5rem 0;">
            If you believe this is an error, please contact the site administrator.
        </p>

        <a href="javascript:history.back()" class="back-link">← Go Back</a>

        <div class="footer">
            <p>This page was generated automatically.</p>
            <div class="server-info">Server: EdgeOne Edge Functions | Error Code: HTTP_404_NOT_FOUND</div>
        </div>
    </div>

    <script>
        console.log('%c🎬 TMDB Proxy Service v2.0 (EdgeOne)', 'color: #007bff; font-size: 16px; font-weight: bold;');
        console.log('%cService Status: ✅ Active', 'color: #28a745;');
        console.log('  • Images: /t/p/{size}/{path} (7-day cache)');
        console.log('  • API: /3/{endpoint} (Smart cache 5min-1hr)');
        console.log('  • Health: /health, /ping');
        console.log('%c⚠️ Disguised as 404 for security', 'color: #ffc107;');

        window.testAPI = () => fetch('/3/configuration').then(r=>r.json()).then(console.log);
        window.testImage = () => { const i=new Image(); i.onload=()=>console.log('✅ Image OK'); i.onerror=()=>console.log('❌ Image failed'); i.src='/t/p/w500/bcP7FtskwsNp1ikpMQJzDPjofP5.jpg'; };
    </script>
</body>
</html>`;
}

'use strict';
/**
 * The app's logo as a picture for the start screen: 164 x 164 opaque RGBA (the icon, apps/bcs_youtube/icon.svg, drawn
 * on the start screen's background and cut to its tile), gzipped, base64. Made from icon.svg; see CHANGELOG, Beta 4.
 */
const zlib = require('zlib');
const W = 164, H = 164;
const DATA = 'H4sIAAAAAAAC/+3dTWtcVRjA8cxLMp2XOzeTdDIvpCGJjW3z1nTELKwVbLVdqWDxZW13gijFZaEuXAp1K2grfgDFhW5EUETBRZGgmypS3LVVQVotqG0ez7k0G3GhlZn7POf8B/4foOf59Zy5dyZ30jSVlIiIiIiIiP5Tk5OTpCzsET5xSHHZZH5h1mq1MEjsmXgkgx6ZCWlyySxIi0lmQFpMsvakxSRrThpMss6kySRrTJpMsr6kxSNrS1pcsp6kaY9kTUmLSdaSNJlkHUmLSdaP8EiYxCLhkfCIR8Ij0f8zyZqRFo+sF+GRMIlHwiMRHgmPRHgkPBLhkfBIhEfCIxEeCY94JDwSHq14HDTb8lJtTs5P7JXPysvyTWlNLhfX6S7aKq3Kx+UD8nplUZ6t96WbtvD4L+q5dXq5Opetn4zdR0Pqt8JALkwsyWbSxuM/NOU67Rz+WNjAywi7NTaQt53Le9JpPN5ptblbviyv4CPHrhY35GS9F73HE42u/MyeqKLbrrPVhWg9Pt7oyU33PgYLujrnrnli8/hQ0pEbhUPMX2lnqvPReJxNp+S74hpzV36d82SjH4VHfz3HzPV3zb2vX3bXmiF7PJp0s/fNzNtG747vC9rjh+P7mbOhtl3HG90gPR5strN/H3O21efllSA9vrprgfka7eGkE5xHPoOx2xuVvUF57KQt+WOMe99W898RCsnjA8kMczXevc3pYDw+U+/bWv/aYQz+Lf/5bigeT9Vmba3/JxdFXnxNpLyJxTs9V58NxuPztT221v+rS5K9tr4VefAUHl1+hnjM2aN/bW+LvPOBSOdRPOIxf487r19uRH2G41GZx51XpGc4HpV6jPQMx6NijxGe4Xg04DGiMxyPhjxGcIbj0ZjHwM9wPBr1GOgZjkfjHgM7w/EYgMeAznA8BuQxgDMcjwF6NHyG4zFQj0bPcDwG7tHYGY7HSDwaOcPxGJFHA2c4HvGIRzxyXuOR6xmuZ/DI/R484pH74Xjk80I84pHvU+CR75vhEY98HxeP/L0CHvHI33Phkb93xSMeeR4AHnleCh7xyPOk8Mjz9vCIR55Hikee14xHbR79s9B5nr3x59nXwnme/RONHr/3Ybyn6v1gPO5vTjNT420m7aB+v/CH4kHmarTfxwYyM9kKyuOblSVma7Rh/eZwnh6PJV1ma7RXds0H59H3Bb85bK7brtXm7iA9+j1ymxmb6v3xfUPzkLdH33vu38ecbXTLXcccSTpBe1xxe/+1wgbzNtBb7hp0mBY0ePQ91ujJn+7/HjPX2/fFddmTTkXh0XemOs/clXa9cEgOJzNDN6DJo+9cZZH5K+tmYZCdX6OYvzaPvrPVheyeAhby7yf3vv6RRmdks9fo0Xey3pMrRa5x8v4MZnlI9xmtefQtptNyYWIpu8eAj9Hl94EXanMylcPMNXvc6f6kLecrS/JrAZfD7GJpRU5X56STtnKbtQWPO/l1errez655Pho/IFulVblcXKe76OvSmnxaXs7uJ/q9cH3E53IIHin88Eh4JMIj4ZEIj4RHIjwSHonwSHjEI+GR8IhHsuQRk8T+SFjEJOGRCI9k2SMmCY+ERTySfouYJEwSFvFIeCQ84pJCcIhHwiPhEZdkyyIeSZNFTJI2i5gkbRYxSdosYpK0WcQkabOIy7gNarWIR/ZDzS7xiUf2TIrxXMYm+2CIMW/sERERERERhdBf7O05eUCkAQA=';
/** { w, h, buf }: the pixels (null when they do not unpack to w x h x 4 bytes). */
function logo() {
    try {
        const buf = zlib.gunzipSync(Buffer.from(DATA, 'base64'));
        return buf.length === W * H * 4 ? { w: W, h: H, buf } : null;
    } catch (e) { return null; }
}
module.exports = { logo };

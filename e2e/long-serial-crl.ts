/**
 * A revocation list whose one entry carries a 20-octet serial, the RFC 5280
 * maximum and the size most public CAs now issue: about sixty characters once
 * printed as colon-separated hex. The example CRL of the page has a two-octet
 * serial, which is why a phone layout that hid every column behind the serial
 * went unnoticed. A CRL is public by nature; the throwaway key that signed this
 * one was never written to disk.
 */
export const LONG_SERIAL_CRL = `-----BEGIN X509 CRL-----
MIIBHzCBxQIBATAKBggqhkjOPQQDAjBPMQswCQYDVQQGEwJGUjEUMBIGA1UECgwL
cGtpLXRvb2xib3gxKjAoBgNVBAMMIXBraS10b29sYm94IFRlc3QgQ0EsIGxvbmcg
c2VyaWFscxcNMjYwNTE5MDgwNTA0WhcNMzYwNTE2MDgwNTA0WjA1MDMCFH+jo6Oj
o6Ojo6Ojo6Ojo6Ojo6OjFw0yNjA1MTkwODA1MDRaMAwwCgYDVR0VBAMKAQGgDjAM
MAoGA1UdFAQDAgEBMAoGCCqGSM49BAMCA0kAMEYCIQD9TefHvrB/RkwVoXGIWXGG
yRKW8ZJre6RJah4czJAr9wIhAMbShsQ7Dm+SG2q/vWMYi/un22AclsrZNafHmStn
PMu6
-----END X509 CRL-----`;

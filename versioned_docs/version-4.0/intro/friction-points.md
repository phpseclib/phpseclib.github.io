---
title: Friction Points
---

Some things about phpseclib are liable to trip people up. This page goes over them.

## Using the cryptographic primitives directly

Best practice is to only use phpseclib's cryptographic primitives (AES, RSA, `setPassword()`, etc) directly when you have to. Having to talk to a legacy API or having to decrypt a file that someone else encrypted are good reasons. That's also why phpseclib supports things like DES, RC4 and ECB: not because they're good choices for something new but because there's stuff out there that still uses them.

If you're designing something new then it's easy to make mistakes, even when the algorithms themselves are fine. Like let's say you're encrypting with AES-CBC and want to detect tampering, so you add a MAC. Do you MAC-then-encrypt, encrypt-and-MAC or encrypt-then-MAC? Does the MAC cover the IV? [Authenticated encryption](../symmetric/overview.md#best-practices) (eg. ChaCha20-Poly1305 or AES-GCM) answers those questions for you but you still have to make sure that a nonce is never reused with the same key.

So, for something new, use [libsodium](https://www.php.net/sodium) or an existing format, like CMS or OpenPGP (GPG), instead of coming up with your own. With libsodium, `sodium_crypto_secretbox()` encrypts and authenticates a message and `sodium_crypto_pwhash()` derives a key from a password.

If you go with CMS be aware that phpseclib's [CMS\EncryptedData](../cms/encrypted.mdx) encrypts with CBC and doesn't authenticate, so decrypting a message that's been tampered with can return altered plaintext instead of throwing an exception. AuthEnvelopedData ([RFC5083](https://datatracker.ietf.org/doc/html/rfc5083)), which does authenticate, isn't currently supported.

## setPassword()'s defaults

If all you pass to `setPassword()` is a password then the key is derived using PBKDF2 with SHA-1, 1,000 iterations and a salt of `phpseclib/salt`. That's weak by today's standards and, since the salt is fixed, the same password will always produce the same key. The defaults haven't been changed because doing so would make it so that anything that had previously been encrypted with them could no longer be decrypted without changing the code.

If you're decrypting something that was encrypted with the defaults then use the defaults. Otherwise, see [setKey() vs setPassword()](../symmetric/overview.md#setkey-vs-setpassword) for what to do instead.

## Verifying the server's host key

phpseclib can't tell you whether or not an SSH server's host key is the right one. That'd require knowing what the key is supposed to be and only your application knows where that's saved, be it in a database, on the filesystem or wherever. [Connecting](../ssh2/connect.md) discusses how to do the check but there are three things to watch out for:

- **Check the key before calling `login()`.** The server's signature isn't verified until `getServerPublicHostKey()` is called. If you don't call it until after `login()` then your password may have already been sent to the wrong server.
- **The same RSA key can be returned with different prefixes.** The prefix is the signature algorithm that was negotiated, so an RSA key can start with `rsa-sha2-256`, `rsa-sha2-512` or `ssh-rsa`, whereas OpenSSH's `known_hosts` always uses `ssh-rsa`. The base64-encoded part is the same either way, so compare that.
- **A server can have more than one host key.** phpseclib only gets one of them and which one depends on the algorithms that were negotiated. So if you saved a server's RSA key and an Ed25519 key is later added to that server then phpseclib will return the Ed25519 key and it'll look like the key changed, even though the RSA key is still valid. To avoid that, ask for the type of key that you saved.

`expectServerPublicHostKey()` does all three. It takes the key in the format `getServerPublicHostKey()` returns or in OpenSSH's format (`ssh-rsa AAAA...`), asks the server for that type of key and, if the key doesn't match or its signature isn't valid, throws an exception before anything is sent to the server:

```php
use phpseclib4\Net\SSH2;

$ssh = new SSH2('www.domain.tld');
$ssh->expectServerPublicHostKey('ssh-rsa AAAA...');
$ssh->login('username', 'password');
```

More than one key can be passed, eg. while a server's key is being replaced. Fingerprints can't be used: the key type can't be gotten from one, so phpseclib can't ask the server for that type of key.

If the server no longer has a key of that type then an exception is thrown. Don't just save whatever key the server is using now. Confirm that it's the right one some other way first.

### Why unknown keys aren't rejected

OpenSSH asks you whether to trust a server the first time you connect to it, and paramiko refuses to connect unless the server's key is already in `known_hosts`. phpseclib does neither, on purpose.

phpseclib can't ask, because there's usually no one at a terminal to ask: it's often running in a web request or a cron job. And rejecting unknown keys by default assumes there's a `known_hosts` file that someone has already filled in, which often isn't the case. Think of a web app on shared hosting, connecting to a server that its users typed in, with its settings kept in a database. Rejecting by default would mean that the first connection could only be made by getting the key some other way and pasting it into the application. Faced with that, many people would turn checking off entirely, which is worse than checking on first use.

phpseclib doesn't read `~/.ssh/known_hosts` either. Which file that is depends on which user PHP runs as, so the same code would check keys on a developer's machine and not in production. And checking only the hosts that happen to be listed would reject a changed key for some servers while still accepting any key for the rest.

In a web application, the first-use prompt can be done across two page loads instead:

1. Call `getServerPublicHostKey()` (which doesn't log in), show the user the key's fingerprint and ask whether it's the right server.
2. If they confirm, save the key with the rest of the connection settings. Every connection after that, including unattended ones, checks the key, as shown above, before calling `login()`.

The fingerprint, in the same format that `ssh-keygen -l` uses, can be gotten like this:

```php
$key = base64_decode(explode(' ', $ssh->getServerPublicHostKey())[1]);
echo 'SHA256:' . rtrim(base64_encode(hash('sha256', $key, true)), '=');
```

For anyone reviewing an application that uses phpseclib: phpseclib accepting a host key that hasn't been checked isn't a bug in phpseclib. Checking it is the application's job, as with any SSH library used without a `known_hosts` file. The thing to look for is whether the application compares the key with one it saved, and whether it does so before calling `login()`.

## Timeouts and interrupted transfers

If the connection is closed while you're doing something then an exception is thrown. If the server just stops responding (or if a command takes too long) then the same is true for SFTP and SCP but it's **not** true for `$ssh->exec()`. In that case `exec()` returns whatever output it had received up until that point, so you need to check if it timed out:

```php
$output = $ssh->exec('...');
if ($ssh->isTimeout()) {
    throw new \Exception('Command timed out; $output may be incomplete');
}
```

The default timeout is 10 seconds so this can happen with any slow command. It can be changed with [`$ssh->setTimeout()`](../ssh2/commands.md#settimeout). Also, `$ssh->getExitStatus()` returns `null` if no exit status was received, so make sure you're not treating that as success (ie. `null == 0` is true):

```php
$output = $ssh->exec('...');
if ($ssh->getExitStatus() !== 0) {
    throw new \Exception('Command failed or no exit status was received');
}
```

Servers don't have to send an exit status, and if the command timed out then there won't be one yet. Keep in mind, too, that the exit status and the output are whatever the server says they are. A compromised server can say that a command succeeded when it didn't.

When an SFTP or SCP transfer is interrupted the part that was transferred is left in place, be it the local file that `get()` was writing to or the remote file that `put()` was writing to. That's what makes resuming possible but it also means that a file existing doesn't mean it's complete. If something else might use the file before you've had a chance to deal with the exception then transfer it to a temporary name and rename it afterwards:

```php
$sftp->get('filename.remote', 'filename.local.tmp');
rename('filename.local.tmp', 'filename.local');
```

## Text from the server

Anything the server sends should be treated like any other untrusted input. If you put it in a shell command, an SQL query, an HTML page or a log then escape it for wherever it's going. That includes more than command output and file contents:

- `$ssh->exec()`, `$ssh->read()` and `$ssh->getStdError()`
- file names and directory listings from SFTP and SCP
- `$ssh->getServerIdentification()`, `$ssh->getBannerMessage()`, `$ssh->getDebugMessages()` and `$sftp->getSFTPErrors()`
- the messages of some exceptions. For example, if an SFTP operation fails then the exception message includes the error message the server sent.

The last one is easy to miss because it's common to log exception messages as-is. A malicious server could put a line break in one to add a fake line to your log, or escape codes that do things to the terminal of whoever views the log. If that's a concern then strip control characters out first:

```php
$message = preg_replace('#[\x00-\x1F\x7F]#', '?', $e->getMessage());
```

File names need particular care if you're copying files from the server, because they become local paths. A real server can't send a name with a slash in it but a malicious one could try `../../../etc/cron.d/evil`, or a name like `..`. On Windows, a backslash in a name is also a problem since it's treated as a separator. So check each part of every name before using it:

```php
$localDir = '/var/backup';
foreach ($sftp->nlist('.', true) as $file) {
    $parts = explode('/', $file);
    if (in_array(end($parts), ['.', '..'], true)) {
        continue;
    }
    foreach ($parts as $part) {
        if (
            in_array($part, ['', '.', '..'], true) ||
            str_contains($part, "\0") ||
            (DIRECTORY_SEPARATOR === '\\' && str_contains($part, '\\'))
        ) {
            throw new \Exception('Unexpected file name: ' . json_encode($file));
        }
    }
    $local = "$localDir/$file";
    if (!is_dir(dirname($local))) {
        mkdir(dirname($local), 0755, true);
    }
    $sftp->get($file, $local);
}
```

## Timing attacks

phpseclib is designed to run anywhere PHP does, with or without extensions, and code written in PHP can't be guaranteed to run in constant time. Where protecting against timing attacks is practical phpseclib does so but if someone can time a lot of operations that use your private key then they might be able to learn something about it. How much that matters depends on how you're using phpseclib. An administrator connecting to their own server isn't much of a concern. A public-facing endpoint that decrypts whatever it's sent with the same key is.

If it matters for you then best practice is to have the OpenSSL and sodium extensions installed. phpseclib will use them when it can, although there are some things that it'll still do in PHP. [Security Tradeoffs](speed.md#security-tradeoffs) goes into more detail.

## Keys from people you don't trust

If you let people upload keys, certificates or the like then be aware that they can make your server do a lot of work. Signing with an 8192-bit RSA key can take several seconds if the [GMP extension](https://www.php.net/gmp) isn't installed. Just loading a password-protected key can take a while too, since it's the key that says how many iterations to use.

phpseclib has upper limits (eg. RSA keys can't be larger than 16384 bits) but they're high because there are valid reasons to use large keys and phpseclib has no way of knowing who a key came from. If you know that yours came from someone you don't trust then set your own limits before doing anything with it:

```php
use phpseclib4\Crypt\PublicKeyLoader;
use phpseclib4\Crypt\RSA;

$key = PublicKeyLoader::load($uploaded);
if ($key instanceof RSA && $key->getLength() > 4096) {
    throw new \Exception('RSA keys larger than 4096 bits are not accepted');
}
```

phpseclib doesn't have a lower limit either, since a minimum is a policy decision and old keys can be smaller. If you need one, check for it the same way: best practices would dictate rejecting RSA keys smaller than 2048 bits.

If you need to know whether two keys are the same, compare their complete encodings (eg. `$key->toString('PKCS8')`), not just the public point. EC keys can carry their own curve parameters, so someone can take another person's public point, keep the curve but change its base point, and end up with a key that they know the private key for. That key would match on `getEncodedCoordinates()` but its PKCS8 encoding would be different. (`getFingerprint()` throws an exception for it since OpenSSH doesn't support curves without a name.)

That doesn't help with password-protected keys, since the work has already been done by the time `load()` returns. For those, limit how often someone can make you do it. See also [Public Keys - Best Practices](../publickeys/overview.mdx#best-practices), which discusses which algorithms to use as well.

## X.509 validation

`$x509->validateSignature()` tells you that a certificate was issued by a CA that you trust, that it hasn't been altered and that it hasn't expired. That's useful, especially if you run the CA and know what it issues. Like if your application issues certificates to devices or users then it's a good way to tell if the one you've been given is one of yours.

What it doesn't tell you is if the certificate should be accepted for what you're using it for. It isn't full [RFC 5280](https://datatracker.ietf.org/doc/html/rfc5280#section-6) path validation and returns `true` in some cases where `openssl verify` would fail. In particular:

- **It doesn't check the host name.** Any certificate from a CA that you trust will pass, including one that was issued to someone else. Use [`$x509->validateURL()`](../file/x509.mdx#signatures) as well.
- **It doesn't check what the certificate is for.** A certificate that's only supposed to be used for client authentication will pass even if it's a server that's using it.
- **It doesn't check for revocation unless you set it up.** See [Using CRLs in practice](../file/crl.mdx#using-crls-in-practice).
- **Anything passed to `X509::addCA()` is trusted.** So don't add intermediate certificates that came from whoever you're trying to validate. If you do then they can vouch for themselves.
- **The CA store and the settings are for the whole process.** `X509::addCA()`, `ignoreKeyUsage()`, `setTargetValidationDate()`, the callbacks and the like are static, so in a long-running worker (Swoole, RoadRunner, FrankenPHP's worker mode, a queue worker) they stay set for later requests and are shared by concurrent coroutines. Best practices would dictate setting them up once, at startup, and calling `X509::clearCAStore()` before loading a different set of CAs.

It also returns `false` for certificates and CRLs with a critical extension that phpseclib doesn't process, as RFC 5280 requires. The ones you're most likely to run into are critical certificate policies and, in CRLs, the issuing distribution point extension, which RFC 5280 requires to be critical. If you check an extension yourself, tell phpseclib with `X509::addHandledCriticalExtension()` or `CRL::addHandledCriticalExtension()`.

See [Signatures](../file/x509.mdx#signatures) for the full list of what is and isn't checked.

## PFX files

- **A PFX without a MAC still loads.** The MAC is what tells you that a PFX hasn't been changed, so check [`$pfx->hasMAC()`](../file/pfx.mdx#hasmac) if you need to know that.
- **Bags that can't be decrypted are skipped.** A PFX can use more than one password, so phpseclib loads what it can. [`$pfx->getSkippedBags()`](../file/pfx.mdx#getskippedbags) tells you what it couldn't load.

## Signatures aren't unique

phpseclib only accepts DER encoded ECDSA and DSA signatures, so you can't make a second valid signature by changing how it's encoded. Even so, for ECDSA, if `(r, s)` is a valid signature then so is `(r, n - s)`. Both OpenSSL and phpseclib accept both. If you're detecting replays or removing duplicates, base it on the message that was signed (or a hash of it), not on the signature.

## Static Analysis

[`PublicKeyLoader::load()`](../publickeys/overview.mdx#loading-keys) can return a PublicKey or PrivateKey instance of EC, RSA or DSA  and the methods that each of those possible objects have differ. Like a PublicKey object isn't going to have a `sign()` method and an RSA object isn't going to have a `getCurve()` method either.

This polymorphism makes static analysis tricky. For example, if you're loading a fixed key then checking to see if that fixed key object is an RSA\PrivateKey object is as unnecessary as this:

```php
$found = false;
assert(is_bool($found));
```
Like of course `$found` is bool - you just defined it as a bool.

On the other hand, if you're loading a key that someone uploaded then, at that point, checking the type makes much more sense. Maybe you could check it as part of a switch statement or with an if statement or whatever. But the point is that it's not always needed and although phpseclib can identify the appropriate object from the string that's passed to `PublicKeyLoader::load()` psalm can't.

The same holds true for `CMS::load()`. Like maybe it'll return a [CMS\SignedData](../cms/signed.mdx) instance or maybe it'll return a [CMS\EncryptedData](../cms/encrypted.mdx) instance. Outside of unit tests it's hard to imagine fixed strings being passed into this anywhere near as frequently as fixed strings are liable to be passed into `PublicKeyLoader::load()`.

Another example: `ASN1::map()`. It *can* return an instance of Constructed but it could also return an instance of UTF8String. And although Constructed has a `toArray()` method UTF8String doesn't.

So does that mean that one should do `assert($var instanceof Constructed)` after every `ASN1::map()` call where an instance of Constructed is expected? I would argue not. `ASN1::map()` takes two parameters and the second is a link to the actual map, which is almost always going to be hard-coded and whether or not Constructed would be returned ultimately depends on the map. A fixed map will result in a fixed `ASN1::map()` return value. I suppose one could do `/** @var Constructed */` before every `ASN1::map()` (where appropriate) as well, however, that's a fair amount of work for relatively little gain. Maybe at a future date but not right now.

Since phpseclib makes extensive use of `ASN1::map()` phpseclib's own psalm.xml suppresses UndefinedMethod errors rather than adding a bunch of `assert()` calls that ultimately serve no point other than to appease static analysis. A robust unit test suite should catch any *truly* undefined methods, anyway.

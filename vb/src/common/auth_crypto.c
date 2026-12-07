#define _GNU_SOURCE
#include "auth_crypto.h"

#include <stdio.h>
#include <string.h>

#ifdef _WIN32
#include <windows.h>
#include <bcrypt.h>
#endif

static int auth_random_bytes(unsigned char *bytes, size_t count) {
#ifdef _WIN32
    return BCryptGenRandom(NULL, bytes, (ULONG)count, BCRYPT_USE_SYSTEM_PREFERRED_RNG) == 0 ? 0 : -1;
#else
    FILE *stream = fopen("/dev/urandom", "rb");
    if (!stream) return -1;
    size_t read = fread(bytes, 1, count, stream);
    fclose(stream);
    return read == count ? 0 : -1;
#endif
}

int auth_generate_session_token(char *out, size_t cap) {
    static const char hex[] = "0123456789abcdef";
    unsigned char bytes[16];
    if (!out || cap < 38 || auth_random_bytes(bytes, sizeof(bytes)) != 0) return -1;
    memcpy(out, "sess_", 5);
    for (size_t i = 0; i < sizeof(bytes); ++i) {
        out[5 + i*2] = hex[bytes[i] >> 4];
        out[6 + i*2] = hex[bytes[i] & 15];
    }
    out[37] = '\0';
    return 0;
}

#if defined(__linux__) || defined(__unix__)
#include <crypt.h>

static int generate_salt_string(char *salt_buf) {
    static const char charset[] = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789./";
    unsigned char bytes[16];
    if (auth_random_bytes(bytes, sizeof(bytes)) != 0) return -1;
    memcpy(salt_buf, "$5$", 3);
    for (size_t i = 0; i < sizeof(bytes); ++i) salt_buf[3+i] = charset[bytes[i] & 63];
    salt_buf[19] = '$';
    salt_buf[20] = '\0';
    return 0;
}

int auth_hash_password(const char *password, char *out_hash, size_t out_hash_len) {
    if (!password || !out_hash || out_hash_len == 0) return -1;

    char setting[32];
    if (generate_salt_string(setting) != 0) return -1;

    struct crypt_data data;
    memset(&data, 0, sizeof(data));

    char *res = crypt_r(password, setting, &data);
    if (!res || strlen(res) == 0) return -1;

    if (strlen(res) >= out_hash_len) return -1;
    strncpy(out_hash, res, out_hash_len);
    out_hash[out_hash_len - 1] = '\0';
    return 0;
}

int auth_verify_password(const char *password, const char *stored_hash) {
    if (!password || !stored_hash) return 0;

    struct crypt_data data;
    memset(&data, 0, sizeof(data));

    char *res = crypt_r(password, stored_hash, &data);
    if (!res) return 0;

    return (strcmp(res, stored_hash) == 0) ? 1 : 0;
}

#else
/* Fallback cho Windows MinGW (khi biên dịch thử nghiệm cục bộ) */
int auth_hash_password(const char *password, char *out_hash, size_t out_hash_len) {
    if (!password || !out_hash || out_hash_len < 64) return -1;
    /* Giả lập hash dạng $dummy$<pw> khi không có libcrypt trên MinGW */
    snprintf(out_hash, out_hash_len, "$dummy$%s", password);
    return 0;
}

int auth_verify_password(const char *password, const char *stored_hash) {
    if (!password || !stored_hash) return 0;
    char expected[256];
    snprintf(expected, sizeof(expected), "$dummy$%s", password);
    return (strcmp(expected, stored_hash) == 0) ? 1 : 0;
}
#endif


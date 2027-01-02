#include <stdio.h>
#include <stdint.h>
#include <inttypes.h>
#include <errno.h>
#include <string.h>
#include <sys/quota.h>
#include <linux/dqblk_xfs.h>

#define DEVICE "/dev/loop0"
#ifndef SANDBOX_UID
#define SANDBOX_UID 165536
#endif
#if SANDBOX_UID != 165536 && SANDBOX_UID != 165537
#error Unsupported sandbox UID
#endif

static int query(
    const char *name,
    unsigned int command,
    int id,
    void *buffer
) {
    errno = 0;

    int rc = quotactl(
        (int)QCMD(command, USRQUOTA),
        DEVICE,
        id,
        (char *)buffer
    );

    int saved_errno = errno;

    printf("%s_RC=%d\n", name, rc);

    if (rc != 0) {
        printf("%s_ERRNO=%d\n", name, saved_errno);
        printf("%s_ERROR=%s\n",
               name, strerror(saved_errno));
    }

    return rc;
}

static void print_flags(
    const char *name,
    unsigned int flags
) {
    printf("%s_FLAGS=0x%04x\n", name, flags);

    printf("%s_USER_ACCOUNTING=%s\n",
           name,
           (flags & FS_QUOTA_UDQ_ACCT)
               ? "ON" : "OFF");

    printf("%s_USER_ENFORCEMENT=%s\n",
           name,
           (flags & FS_QUOTA_UDQ_ENFD)
               ? "ON" : "OFF");
}

int main(void) {
    uint32_t format = 0;

    struct if_dqinfo info = {0};
    struct if_dqblk quota = {0};

    fs_quota_stat_t state = {0};
    struct fs_quota_statv statev = {0};

    int failed = 0;

    printf("DEVICE=%s\n", DEVICE);
    printf("SANDBOX_UID=%d\n", SANDBOX_UID);

    printf("\n=== Q_GETFMT ===\n");

    if (query("Q_GETFMT", Q_GETFMT, 0, &format) == 0) {
        printf("QUOTA_FORMAT=%u\n", format);
    } else {
        failed = 1;
    }

    printf("\n=== Q_GETINFO ===\n");

    if (query("Q_GETINFO", Q_GETINFO, 0, &info) == 0) {
        printf("INFO_FLAGS=0x%08x\n", info.dqi_flags);
        printf("INFO_VALID=0x%08x\n", info.dqi_valid);

        printf("SYSTEM_QUOTA_FILE=%s\n",
               (info.dqi_flags & DQF_SYS_FILE)
                   ? "YES" : "NO");

        printf("BLOCK_GRACE_SECONDS=%llu\n",
               (unsigned long long)info.dqi_bgrace);

        printf("INODE_GRACE_SECONDS=%llu\n",
               (unsigned long long)info.dqi_igrace);
    } else {
        failed = 1;
    }

    printf("\n=== Q_GETQUOTA ===\n");

    if (query(
            "Q_GETQUOTA",
            Q_GETQUOTA,
            SANDBOX_UID,
            &quota
        ) == 0) {

        printf("QUOTA_VALID=0x%08x\n", quota.dqb_valid);

        printf("BLOCK_SOFT_KIB=%llu\n",
               (unsigned long long)quota.dqb_bsoftlimit);

        printf("BLOCK_HARD_KIB=%llu\n",
               (unsigned long long)quota.dqb_bhardlimit);

        printf("CURRENT_BYTES=%llu\n",
               (unsigned long long)quota.dqb_curspace);

        printf("INODE_SOFT=%llu\n",
               (unsigned long long)quota.dqb_isoftlimit);

        printf("INODE_HARD=%llu\n",
               (unsigned long long)quota.dqb_ihardlimit);

        printf("CURRENT_INODES=%llu\n",
               (unsigned long long)quota.dqb_curinodes);

        if ((quota.dqb_valid &
             (QIF_LIMITS | QIF_USAGE)) !=
             (QIF_LIMITS | QIF_USAGE)) {
            puts("ERROR: incomplete quota fields");
            failed = 1;
        }

    } else {
        failed = 1;
    }

    printf("\n=== Q_XGETQSTAT ===\n");

    int state_rc = query(
        "Q_XGETQSTAT",
        Q_XGETQSTAT,
        0,
        &state
    );

    if (state_rc == 0) {
        printf("QSTAT_VERSION=%d\n", state.qs_version);
        print_flags("QSTAT", state.qs_flags);

        printf("QSTAT_USER_QUOTA_INODE=%llu\n",
               (unsigned long long)state.qs_uquota.qfs_ino);
    }

    printf("\n=== Q_XGETQSTATV ===\n");

    statev.qs_version = FS_QSTATV_VERSION1;

    int statev_rc = query(
        "Q_XGETQSTATV",
        Q_XGETQSTATV,
        0,
        &statev
    );

    if (statev_rc == 0) {
        printf("QSTATV_VERSION=%d\n", statev.qs_version);
        print_flags("QSTATV", statev.qs_flags);

        printf("QSTATV_USER_QUOTA_INODE=%llu\n",
               (unsigned long long)statev.qs_uquota.qfs_ino);
    }

    printf("\n=== Diagnostic summary ===\n");

    if (state_rc != 0 && statev_rc != 0) {
        puts("DIRECT_ENFORCEMENT_STATE=UNAVAILABLE");
        return failed ? 1 : 2;
    }

    if (state_rc == 0 && statev_rc == 0) {
        if (state.qs_flags != statev.qs_flags) {
            puts("ERROR: quota state APIs disagree");
            return 1;
        }
    }

    unsigned int flags = statev_rc == 0
        ? statev.qs_flags
        : state.qs_flags;

    print_flags("FINAL", flags);

    return failed ? 1 : 0;
}

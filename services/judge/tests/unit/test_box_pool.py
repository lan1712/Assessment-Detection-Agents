"""Synthetic scheduler tests. Never invoke native Isolate."""
import unittest
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

from sandbox.box_pool import BoxPool, BoxLease, PoolBusy, PoolUnavailable


class TestBoxPool(unittest.TestCase):
    def test_invalid_capacity(self):
        for value in (None, False, True, 0, -1, 3, 1.0, "2"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                BoxPool(capacity=value, verify_idle=lambda box: True)

    def test_verifier_required(self):
        with self.assertRaises(ValueError):
            BoxPool(verify_idle=None)

    def test_default_one_box(self):
        pool = BoxPool(verify_idle=lambda box: True)
        lease = pool.acquire()
        self.assertEqual(lease.box_id, 0)
        with self.assertRaises(PoolBusy):
            pool.acquire()
        pool.release(lease, cleanup_confirmed=True)
        self.assertEqual(pool.acquire().box_id, 0)

    def test_simultaneous_reservations(self):
        pool = BoxPool(capacity=2, verify_idle=lambda box: True)
        barrier = Barrier(3)

        def worker():
            lease = pool.acquire()
            barrier.wait(timeout=5)
            barrier.wait(timeout=5)
            pool.release(lease, cleanup_confirmed=True)
            return lease.box_id

        with ThreadPoolExecutor(max_workers=2) as executor:
            futures = [executor.submit(worker) for _ in range(2)]
            barrier.wait(timeout=5)
            try:
                self.assertEqual(pool.snapshot(), {0: "LEASED", 1: "LEASED"})
                with self.assertRaises(PoolBusy):
                    pool.acquire()
            finally:
                barrier.wait(timeout=5)
            self.assertEqual({f.result(timeout=5) for f in futures}, {0, 1})
        self.assertEqual(pool.snapshot(), {0: "IDLE", 1: "IDLE"})

    def test_unconfirmed_idle_is_quarantined(self):
        for value in (False, None, 1, "true"):
            with self.subTest(value=value):
                pool = BoxPool(capacity=2, verify_idle=lambda box: value if box == 0 else True)
                self.assertEqual(pool.acquire().box_id, 1)
                self.assertEqual(pool.snapshot(), {0: "QUARANTINED", 1: "LEASED"})
                with self.assertRaises(PoolBusy):
                    pool.acquire()

    def test_verification_exception_fails_closed(self):
        def verification(box):
            raise RuntimeError("synthetic failure")

        pool = BoxPool(verify_idle=verification)
        with self.assertRaises(PoolUnavailable):
            pool.acquire()
        self.assertEqual(pool.snapshot(), {0: "QUARANTINED"})

    def test_unconfirmed_cleanup_never_reuses_slot(self):
        for value in (False, None, 1, "true"):
            with self.subTest(value=value):
                pool = BoxPool(verify_idle=lambda box: True)
                lease = pool.acquire()
                with self.assertRaises(PoolUnavailable):
                    pool.release(lease, cleanup_confirmed=value)
                self.assertEqual(pool.snapshot(), {0: "QUARANTINED"})
                with self.assertRaises(PoolUnavailable):
                    pool.acquire()

    def test_cleanup_rechecks_idle(self):
        clean = True
        pool = BoxPool(verify_idle=lambda box: clean)
        lease = pool.acquire()
        clean = False
        with self.assertRaises(PoolUnavailable):
            pool.release(lease, cleanup_confirmed=True)
        self.assertEqual(pool.snapshot(), {0: "QUARANTINED"})

    def test_stale_forged_and_foreign_lease_cannot_release(self):
        pool = BoxPool(verify_idle=lambda box: True)
        first = pool.acquire()
        pool.release(first, cleanup_confirmed=True)
        second = pool.acquire()
        other = BoxPool(verify_idle=lambda box: True).acquire()
        for invalid in (first, BoxLease(0), other):
            with self.assertRaises(ValueError):
                pool.release(invalid, cleanup_confirmed=True)
            self.assertEqual(pool.snapshot(), {0: "LEASED"})
        pool.release(second, cleanup_confirmed=True)

    def test_explicit_quarantine_does_not_release_other_slot(self):
        pool = BoxPool(capacity=2, verify_idle=lambda box: True)
        first, second = pool.acquire(), pool.acquire()
        pool.quarantine(first)
        pool.release(second, cleanup_confirmed=True)
        self.assertEqual(pool.acquire().box_id, 1)
        self.assertEqual(pool.snapshot(), {0: "QUARANTINED", 1: "LEASED"})

    def test_snapshot_is_defensive(self):
        pool = BoxPool(verify_idle=lambda box: True)
        snapshot = pool.snapshot()
        snapshot[0] = "LEASED"
        self.assertEqual(pool.snapshot(), {0: "IDLE"})


if __name__ == "__main__":
    unittest.main()

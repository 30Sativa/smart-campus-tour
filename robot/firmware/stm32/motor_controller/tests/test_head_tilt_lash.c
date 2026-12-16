/* Host test cho bu do ro TILT khi doi chieu (HEAD_TILT_BACKLASH_CDEG, mac dinh 250
 * tu 16/12/2026) - thay cho "cu nhun" HEAD_TILT_APPROACH_CDEG.
 *
 *   gcc -std=gnu11 -I tests/stubs -I Core/Inc \
 *       tests/test_head_tilt_lash.c Core/Src/head/head_core.c -lm
 *
 * Mo hinh khe ro that tren truc TILT: dem xung STEP -> vi tri mat rang nang len
 * g_mesh; mat rang dap xuong cao hon g_play; dau g_head nam giua hai mat rang.
 *   MA SAT (robot that 03/12/2026): dau chi di khi bi mot mat rang day.
 *   TRONG LUC (deo Quest, dau thap hon khoang +8 do): dau luon nam tren mat rang
 *   nang len (g_head = g_mesh), khong bao gio co khe ro.
 * Moi test so goc DAU THAT voi goc lenh va voi goc firmware bao (tilt_cdeg). */
#include "head/head_core.h"

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int g_irq_disabled = 0;

static int g_fail = 0;
#define CHECK(cond, msg) do { if (!(cond)) { g_fail++; printf("  FAIL %s   (%s:%d)\n", msg, __FILE__, __LINE__); } \
                              else { printf("  ok   %s\n", msg); } } while (0)

enum { SIG_STEP, SIG_DIR, SIG_EN, SIG_N };
static GPIO_TypeDef g_port[2][SIG_N];
static int g_level[2][SIG_N];
static long g_edges[2];
static uint32_t g_ms;

static const HeadAxisPins PAN_PINS  = { &g_port[0][SIG_STEP], 1U, &g_port[0][SIG_DIR], 1U, 0U, &g_port[0][SIG_EN], 1U };
static const HeadAxisPins TILT_PINS = { &g_port[1][SIG_STEP], 1U, &g_port[1][SIG_DIR], 1U, 0U, &g_port[1][SIG_EN], 1U };

enum { MODE_FRICTION, MODE_GRAVITY };
static int g_mode;
static long g_play, g_mesh, g_head;
static long g_min_mesh;            /* motor TILT thap nhat da toi (xung) */
static long g_up_pulses;           /* so xung di LEN tu luc dat lai */
static long g_down_pulses;         /* so xung di XUONG tu luc dat lai */
static int  g_last_dir;            /* +1 len, -1 xuong, 0 chua chay */

static int apply(int a, int s)
{
	uint32_t v = g_port[a][s].BSRR;
	int rose = 0;
	if (v & 1U) { rose = !g_level[a][s]; g_level[a][s] = 1; }
	if (v & (1U << 16)) { g_level[a][s] = 0; }
	g_port[a][s].BSRR = 0;
	return rose;
}

static void tick(void)
{
	HeadCore_HandleTick();
	for (int a = 0; a < 2; a++)
	{
		apply(a, SIG_DIR);
		apply(a, SIG_EN);
		if (apply(a, SIG_STEP))
		{
			g_edges[a]++;
			if (a == 1)
			{
				int up = g_level[1][SIG_DIR] ? 1 : -1;
				g_mesh += up;
				g_last_dir = up;
				if (up > 0) g_up_pulses++; else g_down_pulses++;
				if (g_mesh < g_min_mesh) g_min_mesh = g_mesh;
				if (g_mode == MODE_GRAVITY)
				{
					g_head = g_mesh;                                          /* kinh keo dau tua mat nang */
				}
				else
				{
					if (g_head < g_mesh) g_head = g_mesh;                     /* mat nang day dau len */
					if (g_head > g_mesh + g_play) g_head = g_mesh + g_play;   /* mat dap day dau xuong */
				}
			}
		}
	}
}

static void run_ms(long ms)
{
	for (long i = 0; i < ms * (HEAD_TICK_HZ / 1000); i++)
	{
		tick();
		if (((i + 1) % (HEAD_TICK_HZ / 1000)) == 0) { g_ms++; HeadCore_Service(g_ms); }
	}
}

static int run_until_idle(void)
{
	HeadStatus st;
	for (long t = 0; t < 30000; t++)
	{
		run_ms(1);
		HeadCore_GetStatus(&st);
		if ((t > 2) && (st.state == HEAD_STATE_IDLE)) return 1;
	}
	return 0;
}

static double spc(void) { return HeadCore_StepsPerCdeg(HEAD_AXIS_TILT) * 100.0; }   /* xung / do */
static long deg_steps(double d) { return lround(d * spc()); }
static double real_deg(void) { return g_head / spc(); }
static double reported_deg(void) { HeadStatus st; HeadCore_GetStatus(&st); return st.tilt_cdeg / 100.0; }

/* Mot xung TILT ~0.007 do; lam tron cdeg->xung lech toi 1 xung. */
#define TOL_DEG 0.02

static void reset_with_play(int mode, double play_deg)
{
	memset(g_port, 0, sizeof(g_port));
	memset(g_level, 0, sizeof(g_level));
	memset(g_edges, 0, sizeof(g_edges));
	g_ms = 0;
	HeadCore_Init(&PAN_PINS, &TILT_PINS);
	(void)HeadCore_Zero();
	g_mode = mode;
	g_play = deg_steps(play_deg);
	g_mesh = 0;
	g_head = 0;      /* nhu sau HOME: doan cuoi HOME di LEN, dau tua mat rang nang */
	g_min_mesh = 0;
	g_up_pulses = 0;
	g_down_pulses = 0;
	g_last_dir = 0;
}

static void reset_counts(void) { g_up_pulses = 0; g_down_pulses = 0; }

static int go(double deg)
{
	(void)HeadCore_Command(0, (int32_t)lround(deg * 100.0));
	return run_until_idle();
}

static const double B = HEAD_TILT_BACKLASH_CDEG / 100.0;

static void test_defaults(void)
{
	printf("test_defaults\n");
	CHECK(HEAD_TILT_BACKLASH_CDEG == 250, "TILT compensates the 2.5 deg backlash on reversal by default");
	CHECK(HEAD_TILT_APPROACH_CDEG == 0, "the old dip (cui them roi di len) is off by default");
}

static void test_reversal_compensates_once_and_keeps_it(void)
{
	printf("test_reversal_compensates_once_and_keeps_it\n");
	reset_with_play(MODE_FRICTION, B);

	long e0 = g_edges[1];
	CHECK(go(-10.0), "-10 (first move down after HOME) finishes");
	CHECK(g_edges[1] - e0 == deg_steps(10.0) + g_play, "down after HOME (which ends going up): the backlash once");
	CHECK(fabs(real_deg() + 10.0) < TOL_DEG, "head really at -10, not 2.5 deg high");
	CHECK(fabs(reported_deg() + 10.0) < 0.011, "firmware reports the head angle -10");

	e0 = g_edges[1];
	CHECK(go(-15.0), "-15 (further down) finishes");
	CHECK(g_edges[1] - e0 == deg_steps(15.0) - deg_steps(10.0), "same direction down: no extra pulses");
	CHECK(fabs(real_deg() + 15.0) < TOL_DEG, "head really at -15");

	reset_counts();
	run_ms(2000);
	CHECK(g_up_pulses == 0 && g_down_pulses == 0, "standing still: the compensation is NOT given back, no dip, no rise");

	e0 = g_edges[1];
	CHECK(go(5.0), "+5 (turning up) finishes");
	CHECK(g_edges[1] - e0 == deg_steps(15.0) + deg_steps(5.0) + g_play, "up after down: the backlash once");
	CHECK(fabs(real_deg() - 5.0) < TOL_DEG && fabs(reported_deg() - 5.0) < 0.011, "head really at +5 and reported +5");

	e0 = g_edges[1];
	CHECK(go(12.0), "+12 (further up) finishes");
	CHECK(g_edges[1] - e0 == deg_steps(12.0) - deg_steps(5.0), "same direction up: no extra pulses");

	CHECK(go(0.0), "back to 0 finishes");
	CHECK(fabs(real_deg()) < TOL_DEG && fabs(reported_deg()) < 0.011, "head really at 0 and reported 0");
}

static void test_no_dip_when_going_down(void)
{
	printf("test_no_dip_when_going_down\n");
	reset_with_play(MODE_FRICTION, B);
	(void)go(10.0);
	reset_counts();
	HeadStatus st;
	(void)HeadCore_Command(0, -500);
	int moving_after = 0;
	(void)run_until_idle();
	HeadCore_GetStatus(&st);
	if (st.state != HEAD_STATE_IDLE) moving_after = 1;
	CHECK(g_up_pulses == 0, "going down to -5: not a single pulse up (no dip-and-rise)");
	CHECK(g_last_dir == -1, "the last motion is down");
	CHECK(moving_after == 0, "status IDLE once the head is there");
	CHECK(fabs(real_deg() + 5.0) < TOL_DEG, "head really at -5");
}

static void test_presets_land_on_the_set_angle(void)
{
	printf("test_presets_land_on_the_set_angle\n");
	reset_with_play(MODE_FRICTION, B);
	static const double seq[] = { 10.0, -10.0, 0.0, -18.0, 18.0, 2.5, 2.0, -0.5, 0.0, 15.0, -3.0 };
	double worst = 0.0;
	for (unsigned k = 0; k < sizeof(seq) / sizeof(seq[0]); k++)
	{
		(void)go(seq[k]);
		double err = fabs(real_deg() - seq[k]);
		if (err > worst) worst = err;
	}
	printf("       worst |real - set| = %.3f deg\n", worst);
	CHECK(worst < TOL_DEG, "POI TILT presets stop on the set angle from either side");
	(void)go(-25.0);
	CHECK(fabs(real_deg() + 18.0) < TOL_DEG, "a preset below the limit is held at -18");
	double stop_gap = (HEAD_TILT_HOME_OFFSET_CDEG / 100.0) + g_min_mesh / spc();
	printf("       motor lowest %.2f deg, stop edge at -%.2f deg (motor), gap %.2f deg\n",
	       g_min_mesh / spc(), HEAD_TILT_HOME_OFFSET_CDEG / 100.0, stop_gap);
	CHECK(stop_gap >= 1.0 - TOL_DEG, "at -18 plus the backlash the motor still stays >= 1 deg from the stop");
}

static void test_taps_and_hold(void)
{
	printf("test_taps_and_hold\n");
	reset_with_play(MODE_FRICTION, B);
	const double tap = 16.0 / spc();     /* STEP 1 buoc du TILT = 16 xung = 0.1125 do */
	long e0 = g_edges[1];
	for (int i = 0; i < 5; i++) { (void)HeadCore_Step(0, 20); (void)run_until_idle(); }
	CHECK(g_edges[1] - e0 == 5 * 320, "5 taps up after HOME: no backlash between same-side taps");
	CHECK(fabs(real_deg() - 5 * 20 * tap) < TOL_DEG, "head up 5 taps");

	e0 = g_edges[1];
	(void)HeadCore_Step(0, -20); (void)run_until_idle();
	CHECK(g_edges[1] - e0 == 320 + g_play && fabs(real_deg() - 4 * 20 * tap) < TOL_DEG,
	      "first tap down: one tap plus the backlash, head moves a full tap");
	e0 = g_edges[1];
	(void)HeadCore_Step(0, -20); (void)run_until_idle();
	CHECK(g_edges[1] - e0 == 320, "second tap down: just the tap");

	e0 = g_edges[1];
	(void)HeadCore_Step(0, 20); (void)run_until_idle();
	CHECK(g_edges[1] - e0 == 320 + g_play && fabs(real_deg() - 4 * 20 * tap) < TOL_DEG,
	      "tap up again: the backlash once more, head moves a full tap");

	(void)go(0.0);
	for (int i = 0; i < 6; i++) { (void)HeadCore_Jog(0, 1, g_ms); run_ms(100); }
	(void)HeadCore_Jog(0, 0, g_ms);
	(void)run_until_idle();
	CHECK(fabs(real_deg() - reported_deg()) < TOL_DEG, "hold up 0.6 s then release: reported angle is the real one");
	reset_counts();
	for (int i = 0; i < 6; i++) { (void)HeadCore_Jog(0, -1, g_ms); run_ms(100); }
	(void)HeadCore_Jog(0, 0, g_ms);
	(void)run_until_idle();
	CHECK(fabs(real_deg() - reported_deg()) < TOL_DEG, "then hold down: still the real one (backlash taken once)");
	CHECK(g_up_pulses == 0, "releasing the down button does not rise back up");
}

static void test_stop_mid_reversal(void)
{
	printf("test_stop_mid_reversal\n");
	reset_with_play(MODE_FRICTION, B);
	(void)go(10.0);
	(void)HeadCore_Command(0, -1000);
	run_ms(20);                     /* van dang quay het khe ro */
	HeadCore_Halt();
	(void)run_until_idle();
	CHECK(fabs(real_deg() - reported_deg()) < TOL_DEG, "STOP inside the backlash: reported angle still the real one");
	(void)go(-4.0);
	CHECK(fabs(real_deg() + 4.0) < TOL_DEG, "and the next command lands exactly");
	(void)go(6.0);
	CHECK(fabs(real_deg() - 6.0) < TOL_DEG, "from either side");
}

static uint32_t g_rng = 4242U;
static double rnd_deg(void)
{
	g_rng = g_rng * 1103515245U + 12345U;
	return ((double)((g_rng >> 8) % 3601U) - 1800.0) / 100.0;
}

static void test_never_drifts(void)
{
	printf("test_never_drifts\n");
	reset_with_play(MODE_FRICTION, B);
	double worst = 0.0;
	for (int k = 0; k < 60; k++)
	{
		double d = rnd_deg();
		(void)go(d);
		double err = fabs(real_deg() - d);
		if (err > worst) worst = err;
	}
	printf("       friction, backlash set = real: worst %.3f deg after 60 random moves\n", worst);
	CHECK(worst < TOL_DEG, "60 random presets: every one lands exactly, nothing accumulates");

	reset_with_play(MODE_FRICTION, B - 0.3);
	worst = 0.0;
	for (int k = 0; k < 60; k++)
	{
		double d = rnd_deg();
		(void)go(d);
		double err = fabs(real_deg() - d);
		if (err > worst) worst = err;
	}
	printf("       friction, backlash set 0.3 deg too large: worst %.3f deg\n", worst);
	CHECK(worst < 0.3 + TOL_DEG, "a backlash 0.3 deg off: error stays within 0.3 deg, never grows");
}

/* Ghi lai danh doi da biet: neu kinh Quest luon keo dau tua mat rang nang (khong co
 * khe ro thuc te), bu chieu xuong lam dau thap hon dung khe ro; khong cong don.
 * Do o -10 do tren robot that (docs/HEAD_PAN_TILT.md "Bu do ro TILT") de biet. */
static void test_quest_gravity_tradeoff(void)
{
	printf("test_quest_gravity_tradeoff\n");
	reset_with_play(MODE_GRAVITY, B);
	(void)go(-10.0);
	printf("       gravity holds the head: after going down to -10 the head is at %.2f deg\n", real_deg());
	CHECK(fabs(real_deg() - (-10.0 - B)) < TOL_DEG, "known: going down ends 2.5 deg low when gravity leaves no play");
	(void)go(5.0);
	CHECK(fabs(real_deg() - 5.0) < TOL_DEG, "going up still lands exactly");
	double worst = 0.0;
	for (int k = 0; k < 60; k++)
	{
		double d = rnd_deg();
		(void)go(d);
		double err = fabs(real_deg() - d);
		if (err > worst) worst = err;
	}
	printf("       gravity: worst %.3f deg after 60 random moves\n", worst);
	CHECK(worst < B + TOL_DEG, "the error never exceeds the backlash: nothing accumulates");
}

int main(void)
{
	printf("HEAD_TILT_BACKLASH_CDEG = %d, HEAD_TILT_APPROACH_CDEG = %d\n", HEAD_TILT_BACKLASH_CDEG, HEAD_TILT_APPROACH_CDEG);
	if (HEAD_TILT_BACKLASH_CDEG == 0)
	{
		printf("Bo qua: HEAD_TILT_BACKLASH_CDEG = 0 (dang dung cach cu, cu nhun)\n");
		return 0;
	}
	test_defaults();
	test_reversal_compensates_once_and_keeps_it();
	test_no_dip_when_going_down();
	test_presets_land_on_the_set_angle();
	test_taps_and_hold();
	test_stop_mid_reversal();
	test_never_drifts();
	test_quest_gravity_tradeoff();
	if (g_fail != 0)
	{
		printf("\n%d TEST FAIL\n", g_fail);
		return 1;
	}
	printf("\nTAT CA TEST PASS\n");
	return 0;
}

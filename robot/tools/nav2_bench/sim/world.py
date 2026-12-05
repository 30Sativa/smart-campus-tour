"""What the offline sim has besides the Nav2 map, shared by sonarsim.py (LiDAR, sonars, clearance log)
and depth_camera/depthsim.py (depth camera), so that every sensor sees the same thing at the same time.

NAVSIM_SONAR_OBST, ';'-separated: kind,x,y,r[,t_on[,t_off[,vx,vy]]][,@d]
  low    : cylinder of radius r, 0.15 m tall: under the 0.47 m LiDAR plane
  tall   : cylinder of radius r, 1.0 m tall: a post the LiDAR sees
  person : a person (r unused): two legs, shoes and a torso around a centre moving at (vx, vy). Walking,
           the feet swing +-0.30 m along the way; the LiDAR plane cuts the legs near the knees while the
           camera sees shins and shoes, which is what left marks on the robot (26/11/2026). Standing,
           the shoes stick out 0.2 m ahead of the shins. A person faces (vx, vy), or -x when standing
           unless the spec gives a heading after the times: kind,x,y,r,t_on,t_off,vx,vy,heading_deg.
  t_on / t_off: seconds after the first goal starts executing (empty = always); @d (last field):
  appears only once the front of the robot's footprint is within d m of it, and t_on counts from then.
Primitives: ('cyl', x, y, r, z0, z1) vertical cylinders and ('box', x, y, yaw, half_l, half_w, z0, z1).
"""
import math


LIDAR_Z = 0.473                       # scan plane above the floor (live TF, 25/11/2026)
HALF_L, HALF_W = 0.4011, 0.2814       # footprint half length / half width
HIP_Z, ANKLE_Z, HIP_HALF = 0.88, 0.08, 0.10
STEP = 0.65                           # one step; a gait cycle is two
SWING = 0.30                          # feet +- along the walking direction


def footprint_gap(pose, x, y, r=0.0):
    """Distance from the footprint at pose to a circle (x, y, r); < 0 = overlap."""
    c, s = math.cos(pose[2]), math.sin(pose[2])
    dx, dy = x - pose[0], y - pose[1]
    lx, ly = c * dx + s * dy, -s * dx + c * dy
    ox, oy = abs(lx) - HALF_L, abs(ly) - HALF_W
    out = math.hypot(max(ox, 0.0), max(oy, 0.0))
    return out + min(max(ox, oy), 0.0) - r


class Thing:
    def __init__(self, spec):
        f = [v.strip() for v in spec.split(',')]
        self.trigger = None
        if f[-1].startswith('@'):
            self.trigger = float(f[-1][1:]); f = f[:-1]
        self.kind = f[0]
        assert self.kind in ('low', 'tall', 'person'), spec
        self.x0, self.y0, self.r = (float(v) for v in f[1:4])
        self.t_on = float(f[4]) if len(f) > 4 and f[4] else None
        self.t_off = float(f[5]) if len(f) > 5 and f[5] else None
        self.vx = float(f[6]) if len(f) > 6 and f[6] else 0.0
        self.vy = float(f[7]) if len(f) > 7 and f[7] else 0.0
        self.heading = math.radians(float(f[8])) if len(f) > 8 and f[8] else None
        self.t_trig = None              # goal time when the trigger fired

    def centre(self, tg, pose=None):
        """(x, y, t since it started moving) at goal time tg, or None when absent. tg None: before any goal."""
        if self.trigger is not None:
            if self.t_trig is None:
                if tg is None or pose is None or footprint_gap(pose, self.x0, self.y0, self.r) > self.trigger:
                    return None
                self.t_trig = tg
            t0 = self.t_trig + (self.t_on or 0.0)
            if tg < t0 or (self.t_off is not None and tg >= self.t_trig + self.t_off):
                return None
            dt = tg - t0
            return self.x0 + self.vx * dt, self.y0 + self.vy * dt, dt
        if tg is None:
            return (self.x0, self.y0, 0.0) if self.t_on is None else None
        if (self.t_on is not None and tg < self.t_on) or (self.t_off is not None and tg >= self.t_off):
            return None
        dt = tg - max(self.t_on or 0.0, 0.0)
        return self.x0 + self.vx * dt, self.y0 + self.vy * dt, dt

    def parts(self, tg, pose=None):
        c = self.centre(tg, pose)
        if c is None:
            return []
        x, y, dt = c
        if self.kind == 'low':
            return [('cyl', x, y, self.r, 0.0, 0.15)]
        if self.kind == 'tall':
            return [('cyl', x, y, self.r, 0.0, 1.0)]
        return person_parts(x, y, self.vx, self.vy, dt, self.heading)


def person_parts(x, y, vx, vy, dt, heading=None):
    v = math.hypot(vx, vy)
    yaw = math.atan2(vy, vx) if v > 0.05 else (heading if heading is not None else math.pi)
    ux, uy = math.cos(yaw), math.sin(yaw)          # forward
    lx, ly = -uy, ux                               # left
    phase = 2 * math.pi * (v * dt) / (2 * STEP) if v > 0.05 else 0.0
    out = []
    for i, side in enumerate((1.0, -1.0)):
        a = SWING * math.sin(phase + i * math.pi) if v > 0.05 else 0.0
        hx, hy = x + side * HIP_HALF * lx, y + side * HIP_HALF * ly
        ax, ay = hx + a * ux, hy + a * uy                       # ankle
        for z0, z1, r in ((ANKLE_Z, 0.28, 0.050), (0.28, 0.48, 0.055), (0.48, 0.68, 0.065), (0.68, HIP_Z, 0.075)):
            k = ((z0 + z1) / 2 - ANKLE_Z) / (HIP_Z - ANKLE_Z)
            out.append(('cyl', ax + k * (hx - ax), ay + k * (hy - ay), r, z0 if z0 > ANKLE_Z else 0.0, z1))
        # a shoe: heel and instep 0.10 m tall from 0.06 m behind the ankle to 0.08 m ahead, the toe 0.06 m
        # tall on to 0.20 m ahead (under the depth layers' 8 cm cut), 0.10 m wide
        out.append(('box', ax + 0.01 * ux, ay + 0.01 * uy, yaw, 0.07, 0.05, 0.0, 0.10))
        out.append(('box', ax + 0.14 * ux, ay + 0.14 * uy, yaw, 0.06, 0.05, 0.0, 0.06))
    out.append(('cyl', x, y, 0.17, HIP_Z, 1.65))                  # torso
    return out


def cut(parts, z):
    """Circles (x, y, r) where the parts cross the horizontal plane at height z."""
    out = []
    for p in parts:
        if p[0] == 'cyl' and p[4] <= z <= p[5]:
            out.append((p[1], p[2], p[3]))
        elif p[0] == 'box' and p[6] <= z <= p[7]:
            out.append((p[1], p[2], math.hypot(p[4], p[5])))
    return out


def near_floor(parts, z1=0.35):
    """Circles of everything up to z1 high (what the tilted-down sonars and a bumper can meet)."""
    out = []
    for p in parts:
        if p[0] == 'cyl' and p[4] <= z1:
            out.append((p[1], p[2], p[3]))
        elif p[0] == 'box' and p[6] <= z1:
            out.append((p[1], p[2], math.hypot(p[4], p[5])))
    return out


def load(spec):
    return [Thing(s) for s in filter(None, (spec or '').split(';'))]

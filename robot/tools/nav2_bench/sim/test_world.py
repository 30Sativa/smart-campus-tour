"""sim/world.py and depth_camera/depth_render.py: the sim's people, triggers and depth image."""
import math
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, '..', '..', 'depth_camera'))
import depth_render as dr  # noqa: E402
import world  # noqa: E402

CAM = (0.394, 0.0, 0.2728)


def test_the_lidar_plane_cuts_a_person_at_the_legs_only():
    parts = world.person_parts(2.0, 0.0, 0.0, 0.5, 1.0)
    cut = world.cut(parts, world.LIDAR_Z)
    assert len(cut) == 2                                   # two legs, no torso, no shoes
    assert all(r < 0.08 for _, _, r in cut)


def test_walking_feet_lead_and_trail_the_knees():
    # half a step in: one foot ahead, one behind along the walking direction (+y)
    parts = world.person_parts(2.0, 0.0, 0.0, 1.0, 0.65 / 2 / 1.0)
    knees = world.cut(parts, world.LIDAR_Z)
    shoes = [p for p in parts if p[0] == 'box' and p[7] == 0.10]
    ky = sorted(k[1] for k in knees)
    sy = sorted(s[2] for s in shoes)
    assert sy[0] < ky[0] and sy[1] > ky[1]


def test_a_standing_persons_shoes_reach_ahead_of_the_shins():
    parts = world.person_parts(2.0, 0.0, 0.0, 0.0, 0.0, heading=math.pi)   # facing -x
    toes = [p for p in parts if p[0] == 'box' and p[7] == 0.06]
    assert all(t[1] < 2.0 - 0.1 for t in toes)


def test_a_triggered_thing_appears_when_the_robot_comes_close():
    th = world.Thing('low,3.0,0.0,0.10,,15,@0.75')
    far, near = (1.0, 0.0, 0.0), (3.0 - 0.10 - 0.70 - world.HALF_L, 0.0, 0.0)
    assert th.parts(5.0, far) == []
    assert th.parts(6.0, near) != []                       # fires at 6 s
    assert th.parts(20.0, near) != []                      # still there 14 s later
    assert th.parts(21.5, near) == []                      # gone 15 s after it appeared


def test_depth_image_sees_a_box_occludes_behind_it_and_is_blind_under_0_6_m():
    rng = np.random.default_rng(0)
    box = ('box', 1.5, 0.0, 0.0, 0.15, 0.30, 0.0, 0.15)
    wall = ('box', 3.0, 0.0, 0.0, 0.05, 2.0, 0.0, 2.0)
    d = dr.render((0.0, 0.0, 0.0), CAM, [box, wall], None, floor_p=0.0, rng=rng, noise=False, dropout=0.0)
    centre = d[dr.H // 2 + 25, dr.W // 2]                   # looking down 10 deg: the box face
    assert abs(centre - (1.35 - 0.394)) < 0.02
    top = d[dr.H // 2 - 20, dr.W // 2]                      # looking up: the wall behind, above the box
    assert abs(top - (2.95 - 0.394)) < 0.02
    near = dr.render((1.0, 0.0, 0.0), CAM, [box], None, floor_p=0.0, rng=rng, noise=False, dropout=0.0)
    assert np.isnan(near).all()                             # box face 0.2 m from the lens: nothing


def test_a_glossy_floor_returns_only_some_pixels_and_the_right_edge_is_dark():
    rng = np.random.default_rng(1)
    d = dr.render((0.0, 0.0, 0.0), CAM, [], None, floor_p=0.1, rng=rng, noise=False, dropout=0.0)
    lower = d[dr.H // 2 + 5:, :]
    frac = np.isfinite(lower).mean()
    assert 0.03 < frac < 0.15
    edge = np.arctan(dr.XN[0]) > dr.RIGHT_EDGE
    assert np.isnan(d[:, edge]).all()


def test_a_yawed_camera_sees_the_world_turned():
    rng = np.random.default_rng(0)
    post = ('cyl', 2.0, 0.0, 0.1, 0.0, 1.0)
    straight = dr.render((0.0, 0.0, 0.0), CAM, [post], None, floor_p=0.0, rng=rng, noise=False, dropout=0.0)
    turned = dr.render((0.0, 0.0, 0.0), CAM, [post], None, floor_p=0.0, rng=rng, noise=False, dropout=0.0,
                       cam_yaw=math.radians(8))
    col = lambda d: np.nanmean(np.nonzero(np.isfinite(d).any(0))[0])
    assert col(turned) > col(straight) + 15                  # the post moves right in the image (camera looks left)

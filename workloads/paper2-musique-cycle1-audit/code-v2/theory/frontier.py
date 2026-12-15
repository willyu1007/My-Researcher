"""Deterministic constructions for the paper's finite-list score geometry.

All quantities are in inverse-weight coordinates. The numerical grids are
proof checks only. No query labels, fitted predictors or corpus are involved.
"""
from math import expm1, log1p, sqrt
from numbers import Integral

import numpy as np
from scipy.optimize import brentq


def _validate(n, budget, profiles, diameter, gamma, delta, length, start):
    if (not all(isinstance(k, Integral) for k in (n, budget, profiles))
            or min(n, profiles) < 1 or budget < 2 or min(diameter, delta) < 0
            or min(gamma, length, start) <= 0
            or not all(np.isfinite([diameter, gamma, delta, length, start]))):
        raise ValueError("expected positive sizes, interval and safety, nonnegative error and loss")


def _pairs(z, y, slopes, intercepts, diameter, profiles, budget, gamma, delta):
    """One private source per action plus an entire block of shared anchors."""
    n = len(y)
    eta = diameter / (2 * (budget - 1))
    colors = np.arange(n) % profiles
    extra = (colors.repeat(2)[:, None] != colors[None, :]) * diameter
    bad = np.column_stack((slopes, intercepts))
    offsets = np.column_stack((1/(z[:-1]-y), 1/(z[1:]-y))).ravel() * (gamma + delta)
    good = bad.repeat(2, axis=0)
    good[:, 0] += offsets
    good[:, 1] += 2*eta - delta - offsets*y.repeat(2)
    return {"good": good, "bad": bad, "penalty": 2*eta + extra,
            "bad_points": y, "good_points": z, "eta": eta, "colors": colors, "budget": budget}


def sharp_small_error(n, diameter, profiles, gamma=1, delta=0, length=1, start=1, budget=2):
    """Exact free-site optimum for first active spacing and sufficient profiles."""
    _validate(n, budget, profiles, diameter, gamma, delta, length, start)
    tau = gamma + delta
    c = 4*tau - 2*diameter
    if c < 4*tau/3 - 1e-13*tau or profiles*c < 4*tau - 1e-13*tau:
        raise ValueError("outside the first-spacing regime")
    h = length / (n - 1 + 2*sqrt(tau/c))
    y = start + h*(sqrt(tau/c) + np.arange(n))
    z = np.r_[start, (y[1:]+y[:-1])/2, start+length]
    curvature = c / h**2
    slopes = curvature*(y-start)
    intercepts = .5*curvature*(y-start)**2 - slopes*y
    return _pairs(z, y, slopes, intercepts, diameter, profiles, budget, gamma, delta)



def sharp_two(diameter, gamma=1, delta=0, length=1, start=1, budget=2):
    """Two returns with at least two permissible profiles, all error regimes."""
    _validate(2, budget, 2, diameter, gamma, delta, length, start)
    tau = gamma + delta
    e = diameter / tau
    ratio = sqrt(2/(2-e)) if e <= 1.5 else max(1, 1/(e-1))
    b = length / (2*(1+ratio))
    a = b*ratio
    y = np.array([start+a, start+length-a])
    z = np.array([start, start+length/2, start+length])
    width = max(tau/a + tau/b, 2*tau/a + (2*tau-diameter)/b)
    slopes = np.array([tau/a, width-tau/a])
    intercepts = -slopes*z[1]  # The rivals meet exactly at the common safe site.
    return _pairs(z, y, slopes, intercepts, diameter, 2, budget, gamma, delta)



def _integral(a, b, p):
    return log1p(p*(b-a)/(1+p*a))/p


def optimal_axis(a, b, rho):
    """Minimize norm(u-p*v) times integral(1/(1+p*x)) on p>=0."""
    if not 0 < a < b or not 0 <= rho < 1:
        raise ValueError("positive nontrivial inverse-weight interval, 0 <= correlation < 1")

    def root(p):
        mass = (b-a)/((1+p*a)*(1+p*b))
        mean = (_integral(a, b, p)/mass-1)/p
        return p - (mean+rho)/(1+rho*mean)

    return brentq(root, min(1, a)*.5, max(1, b)*2)


def _axis_norm(p, rho):
    return sqrt((1-p)**2 + 2*p*(1-rho))


def coefficient(error_ratio, profiles, rho, a, b):
    """Leading radius divided by tau*n^2. error_ratio = 2*(r-1)*eta/tau."""
    from robust_path import effective_constant
    p = optimal_axis(a, b, rho)
    return effective_constant(1, profiles, error_ratio)/(2*_axis_norm(p, rho)*_integral(a, b, p))


def _log_remainder(x):
    if abs(x) > .001:
        return expm1(x) - x
    return x*x*(.5+x*(1/6+x*(1/24+x*(1/120+x/720))))


def encoded(n, diameter, profiles, rho, gamma=1, delta=0, length=1, start=1, budget=2):
    """Logarithmically spaced tangents and actual shared two-coordinate embeddings.

    diameter is the physical cap 2*(budget-1)*eta. The two fixed unit
    query vectors have correlation rho, and every action is one vector.
    """
    _validate(n, budget, profiles, diameter, gamma, delta, length, start)
    end, tau = start+length, gamma+delta
    p = optimal_axis(start, end, rho)
    integral = _integral(start, end, p)
    h = integral/n
    z = start+(1+p*start)*np.expm1(p*h*np.arange(n+1))/p
    y = start+(1+p*start)*np.expm1(p*h*(np.arange(n)+.5))/p
    beta = 0.0
    for d in range(1, n):
        cost = 0 if d % profiles == 0 else diameter
        for sign in (-1, 1):
            x = sign*p*d*h
            rise = expm1(x)/expm1(sign*p*h/2)
            beta = max(beta, p*p*(tau*rise-cost)/_log_remainder(x))

    def tangent(t):
        slope = -beta/(p*(1+p*t))
        intercept = -beta*np.log1p(p*t)/(p*p) - slope*t
        return np.column_stack((slope, intercept))

    centre = tangent(np.array([start, end])).mean(axis=0)
    s, c = (tangent(y)-centre).T
    model = _pairs(z, y, s, c, diameter, profiles, budget, gamma, delta)
    lines = np.vstack((model["good"], model["bad"]))
    heads = np.array([[1., 0.], [rho, sqrt((1-rho)*(1+rho))]])
    v = np.column_stack((lines[:, 0], (lines[:, 1]-rho*lines[:, 0])/heads[1, 1]))
    limit = coefficient(diameter/tau, profiles, rho, start, end)
    lower = max(0., limit*tau*n*n - p*diameter*n/(2*_axis_norm(p, rho)))
    return model | {"heads": heads, "embeddings": v, "axis": p, "limit": limit,
                    "lower": lower, "radius": np.linalg.norm(v, axis=1).max(), "curvature": beta}

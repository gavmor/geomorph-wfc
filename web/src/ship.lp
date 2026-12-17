% Starship deck plan: choose whole geomorph tiles on a grid.
%
% Data from the tile pipeline (tileset.lp):
%   size/3 side/5 opn/4 port/4 match/2 empty_socket/1 loud/1 personnel/1 tons/2 attr/3
% Facts the app adds per request:
%   gw(W). gh(H).        grid size in cells
%   inmask(X,Y).         cells the hull may occupy
%   free.                the solver may leave masked cells empty (it picks the silhouette)
%   mincells(N).         at least N occupied cells
%   required(R). member(R,T).   some placed tile must be in each required set R
%   need(K,A,B,C).       ship role: sum over placed tiles of (A*attr_K - B*tons) >= C (see highguard.ts)
%
% Directions: 0=N 1=E 2=S 3=W.

dir(0,0,-1). dir(1,1,0). dir(2,0,1). dir(3,-1,0).
opp(0,2). opp(1,3). opp(2,0). opp(3,1).

gx(0..W-1) :- gw(W).   gy(0..H-1) :- gh(H).
rx(-1..W)  :- gw(W).   ry(-1..H)  :- gh(H).   % the grid plus a ring of empty space

% --- placement: whole tiles, never overlapping, only on hull cells ------------
blocked(T,X,Y) :- size(T,CW,CH), gx(X), gy(Y), I=0..CW-1, J=0..CH-1, not inmask(X+I,Y+J).
fits(T,X,Y) :- size(T,CW,CH), gw(W), gh(H), gx(X), gy(Y), X+CW <= W, Y+CH <= H, not blocked(T,X,Y).
{ place(T,X,Y) : fits(T,X,Y) }.

covers(T,X,Y,X+I,Y+J) :- place(T,X,Y), size(T,CW,CH), I=0..CW-1, J=0..CH-1.
occupied(CX,CY) :- covers(_,_,_,CX,CY).
:- gx(CX), gy(CY), 2 { covers(T,X,Y,CX,CY) : fits(T,X,Y) }.

:- not free, inmask(X,Y), not occupied(X,Y).
:- mincells(N), N > #count { CX,CY : occupied(CX,CY) }.
:- required(R), not 1 { place(T,X,Y) : member(R,T), fits(T,X,Y) }.

% --- walls and doors line up --------------------------------------------------
% Project each tile's outward sides onto grid cells; every unoccupied cell (and the
% ring) shows empty space. A side may face a neighbour only if their sockets match.
% Written as support (derive what is allowed, forbid the rest) so grounding touches
% the few thousand match/2 pairs, not every pair of sockets.
edge_socket(X+I,Y+J,D,S) :- place(T,X,Y), side(T,I,J,D,S).
edge_socket(X,Y,D,S) :- rx(X), ry(Y), D=0..3, empty_socket(S), not occupied(X,Y).
allowed(X+DX,Y+DY,O,S2) :- edge_socket(X,Y,D,S1), dir(D,DX,DY), opp(D,O), match(S1,S2).
:- edge_socket(X,Y,D,S), rx(X), ry(Y), dir(D,DX,DY), rx(X+DX), ry(Y+DY), not allowed(X,Y,D,S).

% --- acoustic zoning: loud and personnel tiles may not share an edge ----------
loud_at(X,Y,P) :- covers(T,PX,PY,X,Y), loud(T), P=(PX,PY).
personnel_at(X,Y,P) :- covers(T,PX,PY,X,Y), personnel(T), P=(PX,PY).
:- loud_at(X,Y,P1), dir(_,DX,DY), personnel_at(X+DX,Y+DY,P2), P1 != P2.

% --- engine exhaust: nothing occupied anywhere along the firing line ----------
port_at(X+I,Y+J,D) :- place(T,X,Y), port(T,I,J,D).
ray(X+DX,Y+DY,D,DX,DY) :- port_at(X,Y,D), dir(D,DX,DY).
ray(X+DX,Y+DY,D,DX,DY) :- ray(X,Y,D,DX,DY), rx(X), ry(Y).
:- ray(X,Y,_,_,_), occupied(X,Y).

% --- every occupied cell is reachable through doors and open floor ------------
open_at(X+I,Y+J,D) :- place(T,X,Y), opn(T,I,J,D).
before(X,Y) :- occupied(X,Y), occupied(X2,Y2), (Y2,X2) < (Y,X).
reach(X,Y) :- occupied(X,Y), not before(X,Y).
reach(X+DX,Y+DY) :- reach(X,Y), dir(D,DX,DY), occupied(X+DX,Y+DY), open_at(X,Y,D).
reach(X+DX,Y+DY) :- reach(X,Y), dir(D,DX,DY), opp(D,O), occupied(X+DX,Y+DY), open_at(X+DX,Y+DY,O).
:- occupied(X,Y), not reach(X,Y).

% --- ship role: High Guard 2022 floors, only when the request states some --------
% Hull tonnage is the sum of tons(T,N) over placed tiles, the same total the manifest
% card uses. Each need(K,A,B,C) is one linear floor over all placed tiles; tiles without
% tonnage data cannot be used under a role. Satisficing only: no optimisation.
val(K,T,V) :- attr(K,T,V).
val(K,T,0) :- need(K,_,_,_), tons(T,_), not attr(K,T,_).
:- need(K,A,B,C), #sum { A*V - B*N, T,X,Y : place(T,X,Y), tons(T,N), val(K,T,V) } < C.
:- need(_,_,_,_), place(T,_,_), not tons(T,_).

#show place/3.

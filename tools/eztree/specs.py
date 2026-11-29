# the game's tree variants: EZ-Tree presets with denser crowns and lighter twigs
LIGHT = {'branch': {'segments': {'0': 7, '1': 5, '2': 3, '3': 3}, 'sections': {'0': 8, '1': 6, '2': 4, '3': 2}}}
def m(a, b):
    import copy; o = copy.deepcopy(a)
    for k, v in b.items():
        if isinstance(v, dict) and isinstance(o.get(k), dict): o[k] = m(o[k], v)
        else: o[k] = v
    return o
SPECS = [
    {'name': 'oak_a', 'kind': 'broad', 'preset': 'Oak Medium', 'seed': 101, 'leaf': 'oak', 'bark': 'oak', 'opt': m(LIGHT, {'leaves': {'count': 24, 'size': 2.9}})},
    {'name': 'ash_a', 'kind': 'broad', 'preset': 'Ash Medium', 'seed': 202, 'leaf': 'ash', 'bark': 'oak', 'opt': m(LIGHT, {'leaves': {'count': 20, 'size': 3.0}})},
    {'name': 'oak_b', 'kind': 'broad', 'preset': 'Oak Small', 'seed': 303, 'leaf': 'oak', 'bark': 'oak', 'opt': m(LIGHT, {'leaves': {'count': 26, 'size': 2.8}})},
    {'name': 'ash_b', 'kind': 'broad', 'preset': 'Ash Small', 'seed': 404, 'leaf': 'ash', 'bark': 'oak', 'opt': m(LIGHT, {'leaves': {'count': 22, 'size': 2.9}})},
    {'name': 'pine_a', 'kind': 'fir', 'preset': 'Pine Medium', 'seed': 11, 'leaf': 'pine', 'bark': 'pine', 'opt': m(LIGHT, {'branch': {'sections': {'0': 10, '1': 4}, 'segments': {'1': 3}}, 'leaves': {'count': 34, 'size': 1.6}})},
    {'name': 'pine_b', 'kind': 'fir', 'preset': 'Pine Large', 'seed': 22, 'leaf': 'pine', 'bark': 'pine', 'opt': m(LIGHT, {'branch': {'sections': {'0': 10, '1': 4}, 'segments': {'1': 3}}, 'leaves': {'size': 1.7}})},
    {'name': 'pine_c', 'kind': 'fir', 'preset': 'Pine Small', 'seed': 33, 'leaf': 'pine', 'bark': 'pine', 'opt': m(LIGHT, {'branch': {'sections': {'0': 10, '1': 4}, 'segments': {'1': 3}}, 'leaves': {'size': 1.6}})},
]

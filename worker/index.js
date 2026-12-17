// /world3d/* is the DUST 3D page (inkstub-app/dust-web), served from the cluster through the tunnel;
// everything else is this app's static assets.
const WORLD3D = 'https://scan.inkstub.app'

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname === '/world3d' || url.pathname.startsWith('/world3d/')) {
      return fetch(new Request(WORLD3D + url.pathname + url.search, request))
    }
    return env.ASSETS.fetch(request)
  },
}

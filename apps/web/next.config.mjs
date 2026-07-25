/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@rangxay/contracts"],
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com"
      }
    ]
  }
};

export default nextConfig;

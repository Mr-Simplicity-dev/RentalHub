exports.allowRoles = (...allowedRoles) => {
  return (req, res, next) => {

    if (!req.user || req.user._tokenOnly) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required'
      });
    }

    if (!allowedRoles.includes(req.user.user_type)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    next();
  };
};